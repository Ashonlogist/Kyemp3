import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { feesOn, paidFor } from "../_shared/fee.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const PAYSTACK_SECRET = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Authenticate caller
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing Authorization header");
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user) throw new Error("Unauthorized");

    const { pool_id, units = 1, channel, phone, save_card = false } = await req.json();
    if (!pool_id) throw new Error("pool_id is required");
    if (channel === "mobile_money" && !phone) throw new Error("phone is required for Mobile Money");

    // Load pool
    const { data: pool, error: poolErr } = await supabase
      .from("pools")
      .select("*")
      .eq("id", pool_id)
      .eq("status", "open")
      .maybeSingle();
    if (poolErr || !pool) throw new Error("Pool not found or not open");

    // Load profile
    const { data: profile } = await supabase
      .from("profiles")
      .select("phone, display_name, email")
      .eq("id", user.id)
      .maybeSingle();

    // Check not already joined
    const { data: existing } = await supabase
      .from("pool_contributions")
      .select("id, status")
      .eq("pool_id", pool_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (existing?.status === "confirmed") throw new Error("You have already joined this pool");

    // Calculate amount
    let amount: number;
    if (pool.pool_type === "product") {
      amount = (pool.price_per_participant ?? pool.unit_bulk_price ?? 0) * units;
    } else if (pool.pool_type === "service") {
      amount = pool.discounted_price ?? 0;
    } else {
      amount = pool.total_amount_needed ?? 0; // per-participant for investments — caller sets units
      amount = (pool.price_per_unit ?? 0) * units;
    }
    if (amount <= 0) throw new Error("Invalid pool amount");

    const fees = feesOn(amount);
    const total = paidFor({ amount, ...fees });
    const amountKobo = Math.round(total * 100); // Paystack uses pesewas (GHS kobo)
    const reference = `kyemp3_${pool_id.slice(0, 8)}_${user.id.slice(0, 8)}_${Date.now()}`;
    const email = profile?.email ?? `${user.id}@kyemp3.local`;

    // Build Paystack payload
    const paystackBody: Record<string, unknown> = {
      email,
      amount: amountKobo,
      currency: "GHS",
      reference,
      metadata: {
        pool_id,
        user_id: user.id,
        units,
        display_name: profile?.display_name ?? "",
        // The webhook saves the card (authorization code + masked display) only
        // if the member opted in at checkout. Saved-card data never includes a
        // full card number or CVV.
        save_card: channel === "card" && !!save_card,
      },
    };

    let paystackEndpoint: string;
    if (channel === "mobile_money") {
      paystackEndpoint = "https://api.paystack.co/charge";
      const rawPhone = (phone as string).replace(/\D/g, "");
      let normalizedPhone = rawPhone;
      if (rawPhone.startsWith("0")) normalizedPhone = "233" + rawPhone.slice(1);
      else if (rawPhone.startsWith("+")) normalizedPhone = rawPhone.slice(1);

      // Detect provider from number prefix
      let provider = "mtn";
      if (normalizedPhone.startsWith("23320") || normalizedPhone.startsWith("23350")) provider = "tgo"; // AirtelTigo
      else if (normalizedPhone.startsWith("23357") || normalizedPhone.startsWith("23356")) provider = "vod"; // Telecel/Vodafone

      // Paystack's /charge endpoint expects the phone in Ghanaian local format (0XXXXXXXXX).
      // Accept either a local "0XXX…" number or an international "233/​+233XXX…" number
      // and always normalise to the local form before sending to Paystack.
      const paystackPhone = rawPhone.startsWith("0") ? rawPhone : "0" + rawPhone.slice(-9);

      paystackBody.mobile_money = { phone: paystackPhone, provider };
    } else {
      // Card — use standard initialize
      paystackEndpoint = "https://api.paystack.co/transaction/initialize";
    }

    const paystackRes = await fetch(paystackEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(paystackBody),
    });

    const paystackData = await paystackRes.json();
    if (!paystackData.status) {
      throw new Error(paystackData.message ?? "Paystack error");
    }

    // Upsert pending contribution
    const contribPayload = {
      pool_id,
      user_id: user.id,
      amount,
      ...fees,
      units,
      status: "pending",
      paystack_reference: reference,
      paystack_access_code: paystackData.data?.access_code ?? null,
    };

    const { error: saveErr } = existing
      ? await supabase.from("pool_contributions").update(contribPayload).eq("id", existing.id)
      : await supabase.from("pool_contributions").insert(contribPayload);
    if (saveErr) throw new Error("Could not record your order. Please try again.");

    return new Response(
      JSON.stringify({
        reference,
        channel,
        // For card: redirect URL
        authorization_url: paystackData.data?.authorization_url ?? null,
        access_code: paystackData.data?.access_code ?? null,
        // For MoMo: display_text tells user what to do on phone
        display_text: paystackData.data?.display_text ?? null,
        status: paystackData.data?.status ?? "pending",
        amount: total,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: msg }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

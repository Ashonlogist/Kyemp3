import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { feesOn, paidFor } from "../_shared/fee.ts";
import { notifyUser } from "../_shared/notify.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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
    const supabase = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing Authorization header");
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user) throw new Error("Unauthorized");

    const { pool_id, units = 1, payment_method_id } = await req.json();
    if (!pool_id) throw new Error("pool_id is required");
    if (!payment_method_id) throw new Error("payment_method_id is required");

    // Load the saved card and verify ownership.
    const { data: method, error: methodErr } = await supabase
      .from("saved_payment_methods")
      .select("*")
      .eq("id", payment_method_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (methodErr || !method) throw new Error("Saved card not found");

    // Load pool
    const { data: pool, error: poolErr } = await supabase
      .from("pools")
      .select("*")
      .eq("id", pool_id)
      .eq("status", "open")
      .maybeSingle();
    if (poolErr || !pool) throw new Error("Pool not found or not open");

    const { data: profile } = await supabase
      .from("profiles")
      .select("phone, display_name, email")
      .eq("id", user.id)
      .maybeSingle();

    // Not already joined
    const { data: existing } = await supabase
      .from("pool_contributions")
      .select("id, status")
      .eq("pool_id", pool_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (existing?.status === "confirmed") throw new Error("You have already joined this pool");

    // Same amount calculation as initiate-payment
    let amount: number;
    if (pool.pool_type === "product") {
      amount = (pool.price_per_participant ?? pool.unit_bulk_price ?? 0) * units;
    } else if (pool.pool_type === "service") {
      amount = pool.discounted_price ?? 0;
    } else {
      amount = (pool.price_per_unit ?? 0) * units;
    }
    if (amount <= 0) throw new Error("Invalid pool amount");

    const fees = feesOn(amount);
    const total = paidFor({ amount, ...fees });
    const amountPesewas = Math.round(total * 100);
    const reference = `kyemp3_${pool_id.slice(0, 8)}_${user.id.slice(0, 8)}_${Date.now()}_s`;
    const email = profile?.email ?? `${user.id}@kyemp3.local`;

    // Record the pending contribution (same shape as initiate-payment).
    const contribPayload = {
      pool_id,
      user_id: user.id,
      amount,
      ...fees,
      units,
      status: "pending",
      paystack_reference: reference,
      paystack_access_code: null,
    };
    const { error: saveErr } = existing
      ? await supabase.from("pool_contributions").update(contribPayload).eq("id", existing.id)
      : await supabase.from("pool_contributions").insert(contribPayload);
    if (saveErr) throw new Error("Could not record your order. Please try again.");

    // Charge the saved authorization on Paystack.
    const chargeRes = await fetch("https://api.paystack.co/transaction/charge_authorization", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        amount: amountPesewas,
        authorization_code: method.paystack_authorization_code,
        reference,
        currency: "GHS",
        metadata: {
          pool_id,
          user_id: user.id,
          units,
          display_name: profile?.display_name ?? "",
          save_card: false,
        },
      }),
    });
    const chargeData = await chargeRes.json();
    if (!chargeData.status) {
      throw new Error(chargeData.message ?? "Paystack charge error");
    }

    const txStatus = chargeData.data?.status as string;

    if (txStatus === "success") {
      // Confirm contribution + record payment (idempotent; webhook may also fire).
      await supabase
        .from("pool_contributions")
        .update({ status: "confirmed", updated_at: new Date().toISOString() })
        .eq("paystack_reference", reference);
      await supabase.from("payments").upsert({
        pool_id,
        user_id: user.id,
        amount: total,
        paystack_reference: reference,
        paystack_status: "success",
        channel: "card",
        metadata: chargeData.data ?? {},
      }, { onConflict: "paystack_reference" });

      // Refresh the stored card display fields from the latest authorization.
      const auth = chargeData.data?.authorization as Record<string, unknown> | undefined;
      if (auth?.authorization_code) {
        await supabase.from("saved_payment_methods").update({
          last4: (auth.last4 as string) ?? method.last4,
          card_type: (auth.card_type as string) ?? method.card_type,
          brand: (auth.brand as string) ?? method.brand,
          bank: (auth.bank as string) ?? method.bank,
          exp_month: (auth.exp_month as string) ?? method.exp_month,
          exp_year: (auth.exp_year as string) ?? method.exp_year,
        }).eq("id", method.id);
      }

      await notifyUser(supabase, user.id, "payments", {
        title: "Payment confirmed!",
        body: "Your contribution has been confirmed. You're in the pool.",
        type: "payment_confirmed",
        poolId: pool_id,
      });

      return new Response(
        JSON.stringify({ status: "success", reference, amount: total }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (txStatus === "failed") {
      await supabase
        .from("pool_contributions")
        .update({ status: "failed" })
        .eq("paystack_reference", reference);
      return new Response(
        JSON.stringify({ status: "failed", message: chargeData.data?.gateway_response ?? "Charge failed" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Anything else (pending, otp, pin, send_bank, …) — the client polls
    // kyemp3-check-payment, which verifies the reference on Paystack.
    return new Response(
      JSON.stringify({
        status: "pending",
        reference,
        gateway_status: txStatus,
        display_text: chargeData.data?.gateway_response ?? "Payment pending verification…",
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

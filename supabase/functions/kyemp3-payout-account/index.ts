import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Banks Paystack cannot transfer to in Ghana (per current docs) — exclude
// them from the picker so a recipient can never be registered for them.
const UNSUPPORTED_GHANA_BANKS = ["absa", "ecobank", "bank of ghana", "omnibsic", "société général", "societe generale"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const PAYSTACK_SECRET = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing Authorization header");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", "")
    );
    if (authErr || !user) throw new Error("Unauthorized");

    const body = await req.json();
    const action = body.action as string;
    const headers = { Authorization: `Bearer ${PAYSTACK_SECRET}`, "Content-Type": "application/json" };

    async function paystack(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
      const res = await fetch(`https://api.paystack.co${path}`, { headers, ...init });
      return await res.json();
    }

    if (action === "list_banks") {
      const type = (body.type === "mobile_money" ? "mobile_money" : "bank");
      const data = await paystack(`/bank?currency=GHS&type=${type}`);
      if (!data.status) throw new Error((data.message as string) ?? "Failed to load banks");
      const banks = (data.data as Array<{ name: string; code: string }>) ?? [];
      const filtered = type === "bank"
        ? banks.filter(b => !UNSUPPORTED_GHANA_BANKS.some(x => b.name.toLowerCase().includes(x)))
        : banks;
      return new Response(
        JSON.stringify({ ok: true, banks: filtered }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "resolve") {
      const { bank_code, account_number } = body;
      if (!bank_code || !account_number) throw new Error("bank_code and account_number are required");
      const data = await paystack(
        `/bank/resolve?account_number=${encodeURIComponent(account_number)}&bank_code=${encodeURIComponent(bank_code)}`
      );
      if (!data.status) throw new Error((data.message as string) ?? "Could not resolve account");
      return new Response(
        JSON.stringify({ ok: true, account_name: (data.data as { account_name?: string }).account_name ?? "" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "create") {
      const { recipient_type, bank_code, account_number } = body;
      if (recipient_type !== "ghipss" && recipient_type !== "mobile_money") {
        throw new Error("recipient_type must be ghipss or mobile_money");
      }
      if (!bank_code) throw new Error("bank_code is required");
      if (!account_number) throw new Error("account_number is required");

      let name = (body.name as string) ?? "";
      if (recipient_type === "ghipss") {
        // Verify the account and use the returned holder name (Paystack
        // requires the name as registered on the account).
        const resolved = await paystack(
          `/bank/resolve?account_number=${encodeURIComponent(account_number)}&bank_code=${encodeURIComponent(bank_code)}`
        );
        if (!resolved.status) throw new Error((resolved.message as string) ?? "Could not verify account number");
        name = (resolved.data as { account_name?: string }).account_name ?? "";
      }
      if (!name.trim()) throw new Error("Recipient name is required");

      const created = await paystack("/transferrecipient", {
        method: "POST",
        body: JSON.stringify({
          type: recipient_type,
          name: name.trim(),
          account_number,
          bank_code,
          currency: "GHS",
        }),
      });
      if (!created.status) throw new Error((created.message as string) ?? "Paystack could not create recipient");

      const rec = created.data as {
        recipient_code?: string;
        details?: { bank_name?: string; account_name?: string };
      };
      if (!rec.recipient_code) throw new Error("Paystack returned no recipient_code");

      const { error: insErr } = await supabase.from("payout_accounts").insert({
        organizer_id: user.id,
        recipient_code: rec.recipient_code,
        recipient_type,
        bank_code,
        bank_name: rec.details?.bank_name ?? null,
        account_name: rec.details?.account_name ?? name,
        account_number_masked: String(account_number).slice(-4),
        currency: "GHS",
      });
      if (insErr) throw new Error(insErr.message);

      return new Response(
        JSON.stringify({ ok: true, recipient_code: rec.recipient_code }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "remove") {
      const { account_id } = body;
      if (!account_id) throw new Error("account_id is required");

      const { data: account, error: acctErr } = await supabase
        .from("payout_accounts")
        .select("*")
        .eq("id", account_id)
        .eq("organizer_id", user.id)
        .maybeSingle();
      if (acctErr || !account) throw new Error("Payout account not found");

      // Deactivate at Paystack (best-effort — recipient deletion is idempotent).
      await paystack(`/transferrecipient/${encodeURIComponent(account.recipient_code)}`, {
        method: "DELETE",
      });

      const { error: delErr } = await supabase
        .from("payout_accounts")
        .delete()
        .eq("id", account.id)
        .eq("organizer_id", user.id);
      if (delErr) throw new Error(delErr.message);

      return new Response(
        JSON.stringify({ ok: true, account_id }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    throw new Error("Unknown action");
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: msg }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { paidFor } from "../_shared/fee.ts";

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

    const { reference } = await req.json();
    if (!reference) throw new Error("reference is required");

    // Verify user owns this contribution
    const { data: contrib } = await supabase
      .from("pool_contributions")
      .select("user_id, status, pool_id, amount, fee_ghs, processing_fee_ghs")
      .eq("paystack_reference", reference)
      .maybeSingle();

    if (!contrib || contrib.user_id !== user.id) throw new Error("Contribution not found");

    // If already confirmed, return early
    if (contrib.status === "confirmed") {
      return new Response(
        JSON.stringify({ status: "success", contribution_status: "confirmed" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Paystack still calls a refunded payment successful. Don't confirm it again.
    if (contrib.status === "refunded") throw new Error("This payment was refunded");

    // Poll Paystack for transaction status
    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
    );
    const verifyData = await verifyRes.json();

    if (!verifyData.status) throw new Error(verifyData.message ?? "Paystack verify error");

    const txStatus = verifyData.data?.status;
    const gatewayResponse = verifyData.data?.gateway_response ?? "";

    if (txStatus === "success") {
      // Confirm contribution directly (webhook may have already done this)
      await supabase
        .from("pool_contributions")
        .update({ status: "confirmed" })
        .eq("paystack_reference", reference)
        .in("status", ["pending", "failed"]);

      await supabase.from("payments").upsert({
        pool_id: contrib.pool_id,
        user_id: user.id,
        amount: paidFor(contrib),
        paystack_reference: reference,
        paystack_status: "success",
        channel: verifyData.data?.channel ?? null,
        metadata: verifyData.data ?? {},
      }, { onConflict: "paystack_reference" });

      return new Response(
        JSON.stringify({ status: "success", contribution_status: "confirmed" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (txStatus === "failed") {
      await supabase
        .from("pool_contributions")
        .update({ status: "failed" })
        .eq("paystack_reference", reference);

      return new Response(
        JSON.stringify({ status: "failed", message: gatewayResponse }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Still pending (pay_offline, send_otp, etc.)
    return new Response(
      JSON.stringify({
        status: "pending",
        gateway_status: txStatus,
        display_text: verifyData.data?.display_text ?? "Waiting for payment approval on your phone…",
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

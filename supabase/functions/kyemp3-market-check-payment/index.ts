import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { paidFor } from "../_shared/fee.ts";
import { notifyUser } from "../_shared/notify.ts";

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

    // Verify the caller owns the selections for this reference.
    const { data: selections } = await supabase
      .from("market_selections")
      .select("id, buyer_id, status, market_id, amount, fee_ghs, processing_fee_ghs")
      .eq("paystack_reference", reference);

    const mine = (selections ?? []).filter((s) => s.buyer_id === user.id);
    if (mine.length === 0) throw new Error("Order not found");

    const first = mine[0];
    // Lines already confirmed, settled or refunded have nothing left to check.
    const allConfirmed = !mine.some((s) => ["pending", "cancelled"].includes(s.status));
    const marketId = first.market_id as string;

    if (allConfirmed) {
      return new Response(
        JSON.stringify({ status: "success", order_status: "confirmed" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Poll Paystack
    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
    );
    const verifyData = await verifyRes.json();
    if (!verifyData.status) throw new Error(verifyData.message ?? "Paystack verify error");

    const txStatus = verifyData.data?.status as string;
    const gatewayResponse = verifyData.data?.gateway_response ?? "";

    if (txStatus === "success") {
      const total = mine.reduce((sum, s) => sum + paidFor(s), 0);

      await supabase
        .from("market_selections")
        .update({ status: "confirmed", updated_at: new Date().toISOString() })
        .eq("paystack_reference", reference)
        .in("status", ["pending", "cancelled"]);

      await supabase.from("market_payments").upsert({
        market_id: marketId,
        user_id: user.id,
        amount: total,
        paystack_reference: reference,
        paystack_status: "success",
        channel: verifyData.data?.channel ?? null,
        metadata: verifyData.data ?? {},
      }, { onConflict: "paystack_reference" });

      await notifyUser(supabase, user.id, "payments", {
        title: "Order payment confirmed!",
        body: "Your market order has been confirmed. You'll be notified when the market closes and items are packed.",
        type: "market_paid",
        url: `/markets/${marketId}`,
        email: {
          subject: "Your Kyemp3 market order is confirmed",
          title: "Order confirmed",
          body: "Your order payment has been confirmed. You'll be notified once the market closes and distribution begins.",
          rows: [
            { label: "Reference", value: reference },
            { label: "Amount", value: `GHS ${total.toLocaleString()}` },
          ],
          action: { label: "View market", url: `/markets/${marketId}` },
        },
      });

      return new Response(
        JSON.stringify({ status: "success", order_status: "confirmed" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Paystack says "abandoned" for a card page nobody has finished yet, so the
    // buyer can still pay. Only "failed" is final.
    if (txStatus === "failed") {
      await supabase
        .from("market_selections")
        .update({ status: "cancelled" })
        .eq("paystack_reference", reference)
        .eq("status", "pending");
      return new Response(
        JSON.stringify({ status: "failed", message: gatewayResponse }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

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

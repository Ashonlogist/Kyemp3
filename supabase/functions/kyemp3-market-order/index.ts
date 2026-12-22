import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { feesOn, refundFor } from "../_shared/fee.ts";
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

    const { selection_id, action, quantity } = await req.json();
    if (!selection_id) throw new Error("selection_id is required");
    if (!["edit", "cancel"].includes(action)) throw new Error("Invalid action");

    // Load the selection (buyer only).
    const { data: sel } = await supabase
      .from("market_selections")
      .select("id, buyer_id, status, market_id, quantity, amount, fee_ghs, paystack_reference, market_product_id")
      .eq("id", selection_id)
      .eq("buyer_id", user.id)
      .maybeSingle();
    if (!sel) throw new Error("Order not found");

    const marketId = sel.market_id as string;

    if (action === "edit") {
      if (sel.status !== "pending") throw new Error("Only pending orders can be edited");
      const qty = Math.floor(Number(quantity));
      if (!qty || qty <= 0) throw new Error("Invalid quantity");

      const { data: prod } = await supabase
        .from("market_products")
        .select("name, unit_price, max_quantity, min_quantity")
        .eq("id", sel.market_product_id)
        .maybeSingle();
      if (!prod) throw new Error("Product not found");
      if (prod.min_quantity != null && qty < prod.min_quantity) {
        throw new Error(`Minimum quantity for "${prod.name}" is ${prod.min_quantity}`);
      }
      if (prod.max_quantity != null && qty > prod.max_quantity) {
        throw new Error(`Maximum quantity for "${prod.name}" is ${prod.max_quantity}`);
      }
      const amount = Math.round(Number(prod.unit_price) * qty * 100) / 100;

      await supabase
        .from("market_selections")
        .update({ quantity: qty, amount, ...feesOn(amount), updated_at: new Date().toISOString() })
        .eq("id", sel.id);

      return new Response(
        JSON.stringify({ ok: true, selection_id: sel.id, amount }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ---- cancel ----
    if (sel.status === "pending") {
      await supabase
        .from("market_selections")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", sel.id);
      return new Response(
        JSON.stringify({ ok: true, selection_id: sel.id, refund_initiated: false }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (sel.status !== "confirmed") throw new Error("This order can no longer be cancelled");

    // Confirmed → initiate a Paystack refund and mark refunded.
    const { data: market } = await supabase
      .from("markets")
      .select("title")
      .eq("id", marketId)
      .maybeSingle();

    const refundRes = await fetch("https://api.paystack.co/refund", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        transaction: sel.paystack_reference,
        amount: Math.round(refundFor(sel) * 100),
        merchant_note: `Order cancelled — ${market?.title ?? "market order"}`,
      }),
    });
    const refundData = await refundRes.json();
    const refundStatus = refundData.status ? "pending" : "failed";
    if (refundStatus !== "pending") {
      throw new Error(refundData.message ?? "Paystack refund failed");
    }

    await supabase
      .from("market_selections")
      .update({ status: "refunded", updated_at: new Date().toISOString() })
      .eq("id", sel.id);

    // Record the refund event (audit trail).
    await supabase.from("market_refund_events").insert({
      market_selection_id: sel.id,
      market_id: marketId,
      user_id: user.id,
      amount: refundFor(sel),
      paystack_refund_id: refundData.data?.id ? String(refundData.data.id) : null,
      status: refundStatus,
      reason: `Market order cancelled — ${market?.title ?? ""}`,
    });

    await notifyUser(supabase, user.id, "payments", {
      title: "Order cancelled — refund initiated",
      body: "Your order has been cancelled. Your payment is being refunded within 3–5 business days.",
      type: "market_refunded",
      url: `/markets/${marketId}`,
      email: {
        subject: "Your Kyemp3 market order was cancelled",
        title: "Order cancelled — refund initiated",
        body: `Your order in "${market?.title ?? "market"}" has been cancelled. The refund will return to your payment method within 3–5 business days.`,
        rows: [
          { label: "Amount", value: `GHS ${refundFor(sel).toLocaleString()}` },
          { label: "Status", value: "Refund initiated" },
        ],
        action: { label: "View market", url: `/markets/${marketId}` },
      },
    });

    return new Response(
      JSON.stringify({ ok: true, selection_id: sel.id, refund_initiated: true }),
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

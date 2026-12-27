import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { feesOn, refundFor } from "../../shared/fee.ts";
import { paystack, type PaystackReply } from "../lib/paystack.ts";
import { notifyUser } from "../lib/notify.ts";
import { cedis, smsAbout } from "../../shared/sms.ts";

export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const PAYSTACK_SECRET = env.PAYSTACK_SECRET_KEY;
    if (!PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const db = new Db(env);

    const user = await requireUser(req, env);

    const { selection_id, action, quantity } = await req.json<Record<string, any>>();
    if (!selection_id) throw new Error("selection_id is required");
    if (!["edit", "cancel"].includes(action)) throw new Error("Invalid action");

    // Load the selection (buyer only).
    const { data: sel } = await db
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

      const { data: prod } = await db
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

      // A payment already on its way was for the old total. Letting go of its
      // reference means it's refunded if it lands, not counted for the new order.
      const { data: changed } = await db
        .from("market_selections")
        .update({ quantity: qty, amount, ...feesOn(amount), paystack_reference: null })
        .eq("id", sel.id)
        .eq("status", "pending")
        .select("id");
      if (!changed?.length) throw new Error("Only pending orders can be edited");
      if (sel.paystack_reference) {
        await db.from("market_selections").update({ paystack_reference: null })
          .eq("paystack_reference", sel.paystack_reference).eq("status", "pending");
      }

      return json({ ok: true, selection_id: sel.id, amount });
    }

    // ---- cancel ----
    if (sel.status === "pending") {
      await db
        .from("market_selections")
        .update({ status: "cancelled" })
        .eq("id", sel.id)
        .eq("status", "pending");
      return json({ ok: true, selection_id: sel.id, refund_initiated: false });
    }

    if (sel.status !== "confirmed") throw new Error("This order can no longer be cancelled");

    // Confirmed → initiate a Paystack refund and mark refunded.
    const { data: market } = await db
      .from("markets")
      .select("title")
      .eq("id", marketId)
      .maybeSingle();

    // Taken first, so pressing cancel twice can't refund twice.
    const { data: taken } = await db.from("market_selections").update({ status: "refunded" })
      .eq("id", sel.id).eq("status", "confirmed").select("id");
    if (!taken?.length) throw new Error("This order can no longer be cancelled");

    const refundData: PaystackReply = await paystack(PAYSTACK_SECRET, "/refund", {
      transaction: sel.paystack_reference,
      amount: Math.round(refundFor(sel) * 100),
      merchant_note: `Order cancelled: ${market?.title ?? "market order"}`,
    }).catch((err) => ({ status: false, message: String(err) }));
    if (!refundData.status) {
      await db.from("market_selections").update({ status: "confirmed" }).eq("id", sel.id).eq("status", "refunded");
      throw new Error(refundData.message ?? "Paystack refund failed");
    }
    const refundStatus = "pending";

    // Record the refund event (audit trail).
    await db.from("market_refund_events").insert({
      market_selection_id: sel.id,
      market_id: marketId,
      user_id: user.id,
      amount: refundFor(sel),
      paystack_refund_id: refundData.data?.id ? String(refundData.data.id) : null,
      status: refundStatus,
      reason: `Market order cancelled — ${market?.title ?? ""}`,
    });

    await notifyUser(db, user.id, "payments", {
      title: "Order cancelled — refund initiated",
      body: "Your order has been cancelled. Your payment is being refunded within 3–5 business days.",
      type: "market_refunded",
      sms: smsAbout(market?.title, (t) => `Kyemp3: ${cedis(refundFor(sel))} for "${t}" is on its way back to the MoMo or card you paid with.`),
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

    return json({ ok: true, selection_id: sel.id, refund_initiated: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return json({ error: msg }, 400);
  }
}

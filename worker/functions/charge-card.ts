import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { openPoolOrder } from "../lib/order.ts";
import { paystack, paystackKey } from "../lib/paystack.ts";
import { settlePoolPayment } from "../lib/settle.ts";

/** Pays for a pool with a card saved earlier. */
export default async function handler(req: Request, env: Env): Promise<Response> {
  const secret = paystackKey(env);
  const db = new Db(env);
  const user = await requireUser(req, env);
  const { pool_id, units = 1, picks, payment_method_id } = await req.json<Record<string, any>>();
  if (!payment_method_id) throw new Error("payment_method_id is required");

  const { data: method } = await db.from("saved_payment_methods").select("*").eq("id", payment_method_id).eq("user_id", user.id).maybeSingle();
  if (!method) throw new Error("Saved card not found");

  const order = await openPoolOrder(db, user, pool_id, units, picks, { save_card: false });
  const reply = await paystack(secret, "/transaction/charge_authorization", { ...order.charge, authorization_code: method.paystack_authorization_code });
  if (!reply.status) {
    await order.fail();
    throw new Error(reply.message ?? "Paystack charge error");
  }

  const status = reply.data?.status as string;
  if (status === "success") {
    const outcome = await settlePoolPayment(db, secret, { ...reply.data, reference: order.reference, amount: order.charge.amount, metadata: order.charge.metadata });
    if (outcome === "refunded") throw new Error("This pool just closed, so your payment is being refunded");
    return json({ status: "success", reference: order.reference, amount: order.total });
  }
  if (status === "failed") {
    await order.fail();
    return json({ status: "failed", message: reply.data?.gateway_response ?? "Charge failed" });
  }
  // The bank wants another step. The page keeps asking check-payment.
  return json({
    status: "pending",
    reference: order.reference,
    gateway_status: status,
    display_text: reply.data?.gateway_response ?? "Payment pending verification…",
  });
}

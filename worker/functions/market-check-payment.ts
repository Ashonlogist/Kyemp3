import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { paystack, paystackKey } from "../lib/paystack.ts";
import { settleMarketPayment } from "../lib/settle.ts";

export default async function handler(req: Request, env: Env): Promise<Response> {
  const secret = paystackKey(env);
  const db = new Db(env);
  const user = await requireUser(req, env);
  const { reference } = await req.json<Record<string, any>>();
  if (typeof reference !== "string") throw new Error("reference is required");

  const { data: lines } = await db.from("market_selections").select("status").eq("paystack_reference", reference).eq("buyer_id", user.id);
  if (!lines?.length) throw new Error("Order not found");
  if (lines.every((l: { status: string }) => l.status === "refunded")) throw new Error("This payment was refunded");
  // Lines already confirmed, settled or refunded have nothing left to check.
  if (!lines.some((l: { status: string }) => ["pending", "cancelled"].includes(l.status))) {
    return json({ status: "success", order_status: "confirmed" });
  }

  const reply = await paystack(secret, `/transaction/verify/${encodeURIComponent(reference)}`);
  if (!reply.status) throw new Error(reply.message ?? "Paystack verify error");
  const status = reply.data?.status;

  if (status === "success") {
    const outcome = await settleMarketPayment(db, secret, { ...reply.data, reference });
    if (outcome === "refunded") throw new Error("This market has closed, so your payment is being refunded");
    return json({ status: "success", order_status: "confirmed" });
  }
  // Paystack says "abandoned" for a card page nobody has finished yet, so the
  // buyer can still pay. Only "failed" is final.
  if (status === "failed") {
    await db.from("market_selections").update({ status: "cancelled" }).eq("paystack_reference", reference).eq("status", "pending");
    return json({ status: "failed", message: reply.data?.gateway_response ?? "" });
  }
  return json({ status: "pending", gateway_status: status, display_text: reply.data?.display_text ?? "Waiting for payment approval on your phone…" });
}

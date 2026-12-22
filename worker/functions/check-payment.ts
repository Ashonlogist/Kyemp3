import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { paystack, paystackKey } from "../lib/paystack.ts";
import { settlePoolPayment } from "../lib/settle.ts";

/** Asked by the checkout page every few seconds while somebody is paying. */
export default async function handler(req: Request, env: Env): Promise<Response> {
  const secret = paystackKey(env);
  const db = new Db(env);
  const user = await requireUser(req, env);
  const { reference } = await req.json<Record<string, any>>();
  if (typeof reference !== "string") throw new Error("reference is required");

  const { data: order } = await db.from("pool_contributions").select("status").eq("paystack_reference", reference).eq("user_id", user.id).maybeSingle();
  if (!order) throw new Error("Contribution not found");
  if (order.status === "confirmed") return json({ status: "success", contribution_status: "confirmed" });
  if (order.status === "refunded") throw new Error("This payment was refunded");

  const reply = await paystack(secret, `/transaction/verify/${encodeURIComponent(reference)}`);
  if (!reply.status) throw new Error(reply.message ?? "Paystack verify error");
  const status = reply.data?.status;

  if (status === "success") {
    const outcome = await settlePoolPayment(db, secret, { ...reply.data, reference });
    if (outcome === "refunded") throw new Error("This pool has closed, so your payment is being refunded");
    return json({ status: "success", contribution_status: "confirmed" });
  }
  if (status === "failed") {
    await db.from("pool_contributions").update({ status: "failed" }).eq("paystack_reference", reference).eq("status", "pending");
    return json({ status: "failed", message: reply.data?.gateway_response ?? "" });
  }
  return json({ status: "pending", gateway_status: status, display_text: reply.data?.display_text ?? "Waiting for payment approval on your phone…" });
}

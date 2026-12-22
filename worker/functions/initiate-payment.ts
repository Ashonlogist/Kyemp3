import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { momoFor } from "../../shared/phone.ts";
import { openPoolOrder } from "../lib/order.ts";
import { paystack, paystackKey } from "../lib/paystack.ts";

export default async function handler(req: Request, env: Env): Promise<Response> {
  const secret = paystackKey(env);
  const db = new Db(env);
  const user = await requireUser(req, env);
  const { pool_id, units = 1, picks, channel, phone, save_card = false } = await req.json<Record<string, any>>();
  const momo = channel === "mobile_money" ? momoFor(String(phone ?? "")) : null;

  const order = await openPoolOrder(db, user, pool_id, units, picks, { save_card: !momo && !!save_card });
  const reply = momo
    ? await paystack(secret, "/charge", { ...order.charge, mobile_money: momo })
    : await paystack(secret, "/transaction/initialize", { ...order.charge, callback_url: `${env.SITE_URL}/pools/${pool_id}` });
  if (!reply.status) {
    await order.fail();
    throw new Error(reply.message ?? "Paystack error");
  }

  return json({
    reference: order.reference,
    channel,
    // For card: where to pay. For MoMo: what to do on the phone.
    authorization_url: reply.data?.authorization_url ?? null,
    access_code: reply.data?.access_code ?? null,
    display_text: reply.data?.display_text ?? null,
    status: reply.data?.status ?? "pending",
    amount: order.total,
  });
}

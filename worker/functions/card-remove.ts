import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { requireUser } from "../auth.ts";
import { json } from "../http.ts";
import { paystack } from "../lib/paystack.ts";

export default async function handler(req: Request, env: Env): Promise<Response> {
  try {
    const PAYSTACK_SECRET = env.PAYSTACK_SECRET_KEY;
    if (!PAYSTACK_SECRET) throw new Error("PAYSTACK_SECRET_KEY not configured");

    const db = new Db(env);

    const user = await requireUser(req, env);

    const { payment_method_id } = await req.json<Record<string, any>>();
    if (!payment_method_id) throw new Error("payment_method_id is required");

    // Verify ownership.
    const { data: method, error: methodErr } = await db
      .from("saved_payment_methods")
      .select("*")
      .eq("id", payment_method_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (methodErr || !method) throw new Error("Saved card not found");

    // Deactivate the authorization at Paystack FIRST so a removed card can
    // never be charged again, then delete the local row.
    const deactData = await paystack(PAYSTACK_SECRET, "/customer/authorization/deactivate", { authorization_code: method.paystack_authorization_code });
    if (!deactData.status) {
      throw new Error("Paystack couldn't remove this card. Please try again.");
    }

    const { error: delErr } = await db
      .from("saved_payment_methods")
      .delete()
      .eq("id", method.id)
      .eq("user_id", user.id);
    if (delErr) throw new Error(delErr.message);

    return json({ ok: true, payment_method_id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return json({ error: msg }, 400);
  }
}

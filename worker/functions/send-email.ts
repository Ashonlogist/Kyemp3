import { requireUser } from "../auth.ts";
import { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { json } from "../http.ts";
import { sendEmail, type EmailInput } from "../lib/email.ts";

/** Admins only: it goes out under Kyemp3's name, to anyone, saying anything. */
export default async function handler(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env);
  if (user.role !== "admin") throw new Error("Admin only");
  const input = await req.json<EmailInput>();
  if (!input.userId || !input.subject || !input.title) throw new Error("userId, subject and title are required");
  await sendEmail(new Db(env), { ...input, body: input.body ?? "" });
  return json({ ok: true });
}

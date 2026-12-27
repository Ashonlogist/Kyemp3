// Text messages, through Kebsend (kebsend.com). Skipped until KEBSEND_API_KEY is set.
//
// Kebsend says whether it took a text, but not whether the phone got it. So in
// sms_messages, "sent" means taken and "failed" means refused. Codes aren't
// kept: people just ask for another.

import { ghanaPhone } from "../../shared/phone.ts";
import type { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { notifyRole } from "./notify.ts";

/** Payments wait for this, so don't wait long. */
const PATIENCE = 5_000;

export interface SmsInput {
  userId: string;
  text: string;
  type: string;
  poolId?: string | null;
  contributionId?: string | null;
}

export const canText = (env: Env) => Boolean(env.KEBSEND_API_KEY);

/** What went wrong, without anybody's number in it. */
const problem = (text: unknown) => String(text).replace(/\+?\d{9,}/g, "(number)").slice(0, 300);

/** Sends to a number like +233244000000. Returns what went wrong, or null. */
async function send(db: Db, phone: string, text: string): Promise<string | null> {
  let error: string | null = null;
  try {
    const res = await fetch("https://kebsend.com/api/v1/send-sms", {
      method: "POST",
      headers: { Authorization: `Bearer ${db.env.KEBSEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ to: phone.slice(1), message: text, senderId: db.env.KEBSEND_SENDER_ID || "KYEMP3" }),
      signal: AbortSignal.timeout(PATIENCE),
    });
    const reply = await res.json<{ ok?: boolean; message?: string }>().catch(() => null);
    if (!res.ok || !reply || reply.ok === false) error = problem(reply?.message ?? `Kebsend answered ${res.status}`);
    if (error && (res.status === 402 || /credit|balance/i.test(error))) await warnNoCredit(db);
  } catch (err: unknown) {
    error = problem(err instanceof Error ? err.message : "Kebsend didn't answer");
  }
  if (error) console.error("Text not sent:", error);
  return error;
}

/** Tells admins the texts have stopped, at most once a day. */
async function warnNoCredit(db: Db) {
  // In one statement, so many refusals at once make one warning.
  const first = await db.sql(
    `INSERT INTO auth_attempts (key) SELECT 'sms-no-credit'
     WHERE NOT EXISTS (SELECT 1 FROM auth_attempts WHERE key = 'sms-no-credit' AND at > ?) RETURNING key`,
    new Date(Date.now() - 24 * 60 * 60_000).toISOString()).first();
  if (!first) return;
  await notifyRole(db, "admin", {
    title: "Text messages have stopped",
    body: "Kebsend is out of credit, so members aren't getting texts or codes. Top it up on kebsend.com.",
    type: "sms_no_credit",
    email: { subject: "Kyemp3 texts have stopped: Kebsend is out of credit" },
  });
}

/** Sends a code. True if Kebsend took it. */
export async function textCode(db: Db, phone: string, text: string): Promise<boolean> {
  return canText(db.env) && (await send(db, phone, text)) === null;
}

/** Texts an update to a member, if their number is confirmed. Never throws. */
export async function sendSms(db: Db, input: SmsInput): Promise<void> {
  if (!canText(db.env)) return;
  try {
    const { data: profile } = await db.from("profiles").select("phone, phone_verified").eq("id", input.userId).maybeSingle();
    const phone = ghanaPhone(profile?.phone);
    if (!phone || !profile?.phone_verified) return;

    const error = await send(db, phone, input.text);
    await db.from("sms_messages").insert({
      user_id: input.userId, type: input.type, pool_id: input.poolId ?? null, contribution_id: input.contributionId ?? null,
      status: error ? "failed" : "sent", error,
    });
  } catch (err: unknown) {
    console.error("Could not text an update:", err instanceof Error ? err.message : err);
  }
}

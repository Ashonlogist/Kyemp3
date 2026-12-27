// Text messages, through Kebsend (kebsend.com). Skipped until KEBSEND_API_KEY is set.
//
// Kebsend says whether it took a text, but not whether the phone got it. So in
// sms_messages, "sent" means taken, "failed" means refused, and "pending" means
// it didn't answer in time, though the text often still arrives. Codes aren't
// kept: people just ask for another.

import { ghanaPhone } from "../../shared/phone.ts";
import type { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { notifyRole } from "./notify.ts";

/** Someone is looking at the screen for a code. Payments shouldn't wait as long. */
const PATIENCE = { code: 15_000, update: 5_000 };

interface Outcome { status: "sent" | "failed" | "pending"; error: string | null; /** Out of credit. */ broke?: boolean }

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

/** Sends to a number like +233244000000. */
async function send(db: Db, phone: string, text: string, kind: keyof typeof PATIENCE): Promise<Outcome> {
  const start = Date.now();
  const result = await ask(db, phone, text, PATIENCE[kind]);
  if (result.error) console.error(`Text ${result.status} after ${Date.now() - start}ms:`, result.error);
  return result;
}

async function ask(db: Db, phone: string, text: string, patience: number): Promise<Outcome> {
  try {
    const res = await fetch("https://kebsend.com/api/v1/send-sms", {
      method: "POST",
      headers: { Authorization: `Bearer ${db.env.KEBSEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ to: phone.slice(1), message: text, senderId: db.env.KEBSEND_SENDER_ID || "KYEMP3" }),
      signal: AbortSignal.timeout(patience),
    });
    const reply = await res.json<{ ok?: boolean; message?: string }>().catch(() => null);
    if (res.ok && reply?.ok !== false) return { status: "sent", error: null };
    const error = problem(`${res.status} ${reply?.message ?? "with no reason"}`);
    const broke = res.status === 402 || /credit|balance/i.test(error);
    if (broke) await warnNoCredit(db);
    return { status: "failed", error, broke };
  } catch (err: unknown) {
    // Too slow isn't a no: the text is usually on its way.
    const slow = err instanceof Error && err.name === "TimeoutError";
    return { status: slow ? "pending" : "failed", error: problem(err instanceof Error ? err.message : err) };
  }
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

/** Sends an admin's text. The caller checks that this person may get it. */
export const textMember = (db: Db, phone: string, text: string) => send(db, phone, text, "code");

/** Credits left at Kebsend, or null if it won't say. */
export async function smsBalance(env: Env): Promise<number | null> {
  if (!canText(env)) return null;
  try {
    const res = await fetch("https://kebsend.com/api/v1/balance", {
      headers: { Authorization: `Bearer ${env.KEBSEND_API_KEY}` }, signal: AbortSignal.timeout(PATIENCE.update),
    });
    const { balance } = await res.json<{ balance?: unknown }>();
    return typeof balance === "number" ? balance : null;
  } catch { return null; }
}

/** Sends a code. False only if Kebsend refused it. */
export async function textCode(db: Db, phone: string, text: string): Promise<boolean> {
  return canText(db.env) && (await send(db, phone, text, "code")).status !== "failed";
}

/** Texts an update to a member, if their number is confirmed. Never throws. */
export async function sendSms(db: Db, input: SmsInput): Promise<void> {
  if (!canText(db.env)) return;
  try {
    const { data: profile } = await db.from("profiles").select("phone, phone_verified").eq("id", input.userId).maybeSingle();
    const phone = ghanaPhone(profile?.phone);
    if (!phone || !profile?.phone_verified) return;

    const { status, error } = await send(db, phone, input.text, "update");
    await db.from("sms_messages").insert({
      user_id: input.userId, type: input.type, pool_id: input.poolId ?? null, contribution_id: input.contributionId ?? null,
      status, error,
    });
  } catch (err: unknown) {
    console.error("Could not text an update:", err instanceof Error ? err.message : err);
  }
}

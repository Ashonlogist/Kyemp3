// Text messages, through Zend (tryzend.com). Skipped until ZEND_API_KEY is set.
//
// Zend takes a text first and delivers it later, then tells us how it went at
// /api/zend/webhook (worker/functions/zend-webhook.ts). sms_messages keeps the
// outcome of every update. Codes aren't kept: people just ask for another.

import { ghanaPhone } from "../../shared/phone.ts";
import type { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { notifyRole } from "./notify.ts";

const ZEND = "https://api.tryzend.com";
/** Payments wait for this, so don't wait long. */
const PATIENCE = 5_000;

export interface SmsInput {
  userId: string;
  text: string;
  type: string;
  poolId?: string | null;
  contributionId?: string | null;
}

/** What went wrong, without anybody's number in it. */
export const problem = (text: unknown) => String(text).replace(/\+?\d{9,}/g, "(number)").slice(0, 300);

export const canText = (env: Env) => Boolean(env.ZEND_API_KEY);

type Reply = { id: string; error?: undefined } | { id?: undefined; error: string };

async function zend(env: Env, method: "POST" | "PUT", path: string, body?: unknown): Promise<Reply> {
  try {
    const res = await fetch(ZEND + path, {
      method,
      headers: { "x-api-key": env.ZEND_API_KEY!, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(PATIENCE),
    });
    const reply = await res.json<{ id?: string; message?: string | string[] }>().catch(() => null);
    if (res.ok && reply?.id) return { id: String(reply.id) };
    return { error: problem(reply?.message ?? `Zend answered ${res.status}`) };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : "Zend didn't answer" };
  }
}

async function send(db: Db, phone: string, text: string, priority: "urgent" | "normal"): Promise<Reply> {
  const reply = await zend(db.env, "POST", "/messages", {
    to: phone, body: text, preferred_channels: ["sms"], sender_id: db.env.ZEND_SENDER_ID, priority,
  });
  if (reply.error) {
    console.error("Zend refused a text:", reply.error);
    if (/credit/i.test(reply.error)) await warnNoCredit(db);
  }
  return reply;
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
    body: "Zend is out of credit, so members aren't getting texts or codes. Top it up on tryzend.com.",
    type: "sms_no_credit",
    email: { subject: "Kyemp3 texts have stopped: Zend is out of credit" },
  }).catch((err) => console.error("Could not warn about Zend credit:", err));
}

/** Sends a code to a number like +233244000000. True if Zend took it. */
export async function textCode(db: Db, phone: string, text: string): Promise<boolean> {
  return canText(db.env) && !(await send(db, phone, text, "urgent")).error;
}

/** Texts an update to a member, if their number is confirmed. Never throws. */
export async function sendSms(db: Db, input: SmsInput): Promise<void> {
  if (!canText(db.env)) return;
  try {
    const { data: profile } = await db.from("profiles").select("phone, phone_verified").eq("id", input.userId).maybeSingle();
    const phone = ghanaPhone(profile?.phone);
    if (!phone || !profile?.phone_verified) return;

    const { id, error } = await send(db, phone, input.text, "normal");
    // Zend may have reported on it already. Keep that, and add whose it was.
    await db.sql(
      `INSERT INTO sms_messages (id, user_id, type, pool_id, contribution_id, status, error) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id, type = excluded.type, pool_id = excluded.pool_id, contribution_id = excluded.contribution_id`,
      id ?? `refused-${crypto.randomUUID()}`, input.userId, input.type, input.poolId ?? null, input.contributionId ?? null,
      error ? "failed" : "pending", error ?? null).run();
    if (id) await retryOnce(db, id);
  } catch (err: unknown) {
    console.error("Could not text an update:", err instanceof Error ? err.message : err);
  }
}

/** Has Zend try a failed update again, the first time only. */
export async function retryOnce(db: Db, id: string): Promise<void> {
  // In one statement, so two reports at once can't both retry.
  const claimed = await db.sql(
    "UPDATE sms_messages SET status = 'pending', retried = 1 WHERE id = ? AND status = 'failed' AND retried = 0 AND user_id IS NOT NULL RETURNING id", id).first();
  if (!claimed) return;
  const { error } = await zend(db.env, "PUT", `/messages/${encodeURIComponent(id)}/retry`);
  if (error) await db.sql("UPDATE sms_messages SET status = 'failed', error = ? WHERE id = ? AND status = 'pending'", error, id).run();
}

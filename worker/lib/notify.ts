// Central notification dispatch for the server.
//
// Every notification event routes through here instead of calling
// the notifications table / sendEmail independently. The single path guarantees:
//   1. the in-app `notifications` row is always written (never optional);
//   2. email / sms / push fire only if the user's notification_preferences
//      allow that (category, channel);
//   3. payments->email is non-optional: money events always email, even if a
//      user somehow disabled it, so a charge/refund can never go un-noticed.
//
// notifyRole() targets operational people (admins/staff) with a hardcoded
// in-app + email default — they don't get a personal preferences UI.

import type { Db } from "../db.ts";
import { sendEmail, type EmailInput } from "./email.ts";
import { sendSms } from "./sms.ts";
import { sendPush } from "./push.ts";

export type NotificationCategory = "payments" | "fulfillment" | "social" | "account";
export type NotificationChannel = "email" | "sms" | "push";

export const CATEGORIES: NotificationCategory[] = ["payments", "fulfillment", "social", "account"];
export const CHANNELS: NotificationChannel[] = ["email", "sms", "push"];

// What people get until they change it in their settings (src/lib/push.ts shows the same).
export const DEFAULT_PREFERENCES: Record<NotificationCategory, Record<NotificationChannel, boolean>> = {
  payments: { email: true, sms: true, push: true },
  fulfillment: { email: true, sms: true, push: true },
  social: { email: false, sms: false, push: false },
  account: { email: true, sms: false, push: true },
};

// Channels that cannot be turned off for a category (money visibility).
const LOCKED_EMAIL: Record<NotificationCategory, boolean> = {
  payments: true,
  fulfillment: false,
  social: false,
  account: false,
};

export interface EmailExtras {
  subject: string;
  /** Optional overrides — email copy can differ from the in-app copy. */
  title?: string;
  body?: string;
  rows?: { label: string; value: string }[];
  action?: { label: string; url: string } | null;
}

export interface NotifyPayload {
  title: string;
  body: string;
  type: string;
  poolId?: string | null;
  /** If omitted, email copy is derived from title/body. */
  email?: EmailExtras;
  /** Only events with words for a text are texted. Write them with smsAbout. */
  sms?: string;
  /** The pool order it's about, so staff can see if the text arrived. */
  contributionId?: string;
  /** Deep link used for the push notification (defaults to pool detail or home). */
  url?: string;
}

function defaultEmailFor(
  userId: string,
  type: string,
  payload: NotifyPayload
): EmailInput {
  return {
    userId,
    type,
    subject: payload.email?.subject ?? payload.title,
    title: payload.email?.title ?? payload.title,
    body: payload.email?.body ?? payload.body,
    rows: payload.email?.rows,
    action: payload.email?.action,
  };
}

async function loadPreferences(
  db: Db,
  userId: string,
  category: NotificationCategory
): Promise<Record<NotificationChannel, boolean>> {
  const { data } = await db
    .from("notification_preferences")
    .select("channel, enabled")
    .eq("user_id", userId)
    .eq("category", category);

  const rows = (data ?? []) as { channel: NotificationChannel; enabled: boolean }[];
  if (rows.length === 0) {
    return { ...DEFAULT_PREFERENCES[category] };
  }
  const map = { ...DEFAULT_PREFERENCES[category] };
  for (const r of rows) {
    if (r.channel in map) map[r.channel] = r.enabled;
  }
  return map;
}

export async function notifyUser(
  db: Db,
  userId: string,
  category: NotificationCategory,
  payload: NotifyPayload
): Promise<void> {
  // 1. In-app is never optional.
  await db.from("notifications").insert({ user_id: userId, title: payload.title, body: payload.body, type: payload.type, pool_id: payload.poolId ?? null });

  const prefs = await loadPreferences(db, userId, category);

  // 2. Email.
  const emailOn = prefs.email || LOCKED_EMAIL[category];
  if (emailOn) {
    await sendEmail(db, defaultEmailFor(userId, payload.type, payload));
  }

  // 3. SMS (skips automatically if the user has no confirmed phone).
  if (prefs.sms && payload.sms) {
    await sendSms(db, { userId, text: payload.sms, type: payload.type, poolId: payload.poolId, contributionId: payload.contributionId });
  }

  // 4. Web push (skips automatically if no subscriptions / no VAPID keys).
  if (prefs.push) {
    const url = payload.url ?? (payload.poolId ? `/pools/${payload.poolId}` : "/");
    await sendPush(db, { userId, title: payload.title, body: payload.body, url });
  }
}

export interface RoleNotifyPayload extends NotifyPayload {
  /** Email copy for the operational alert. Required for admin/staff alerts. */
  email: EmailExtras;
}

/**
 * Sends an operational alert (in-app + email, no preferences) to every user
 * holding `role`. Used for admin/staff-directed notifications.
 */
export async function notifyRole(
  db: Db,
  role: "admin" | "staff",
  payload: RoleNotifyPayload
): Promise<void> {
  const { data: targets } = await db
    .from("profiles")
    .select("id")
    .eq("role", role);

  for (const t of targets ?? []) {
    await db.from("notifications").insert({ user_id: t.id, title: payload.title, body: payload.body, type: payload.type, pool_id: payload.poolId ?? null });
    await sendEmail(db, defaultEmailFor(t.id, payload.type, payload));
  }
}

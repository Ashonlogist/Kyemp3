// Central notification dispatch for Kyemp3 edge functions.
//
// Every notification event routes through here instead of calling
// create_notification / sendEmail independently. The single path guarantees:
//   1. the in-app `notifications` row is always written (never optional);
//   2. email / sms / push fire only if the user's notification_preferences
//      allow that (category, channel);
//   3. payments->email is non-optional: money events always email, even if a
//      user somehow disabled it, so a charge/refund can never go un-noticed.
//
// notifyRole() targets operational people (admins/staff) with a hardcoded
// in-app + email default — they don't get a personal preferences UI.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { sendEmail, type EmailInput } from "./email.ts";
import { sendSms } from "./sms.ts";
import { sendPush } from "./push.ts";

// Loosely-typed client so table/RPC calls typecheck (rows are `any`, not `never`)
// for every supabase-js instantiation the callers pass in.
export type Kyemp3Client = SupabaseClient<any, any, any, any, any>;export type NotificationCategory = "payments" | "fulfillment" | "social" | "account";
export type NotificationChannel = "email" | "sms" | "push";

export const CATEGORIES: NotificationCategory[] = ["payments", "fulfillment", "social", "account"];
export const CHANNELS: NotificationChannel[] = ["email", "sms", "push"];

// Mirrors the DB seed in 20260809000001_kyemp3_notification_preferences.sql.
// Used as the fallback for users created before the table existed.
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
  /** Custom SMS text; defaults to a trimmed body. */
  sms?: string;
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
  supabase: Kyemp3Client,
  userId: string,
  category: NotificationCategory
): Promise<Record<NotificationChannel, boolean>> {
  const { data } = await supabase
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
  supabase: Kyemp3Client,
  userId: string,
  category: NotificationCategory,
  payload: NotifyPayload
): Promise<void> {
  // 1. In-app is never optional.
  await supabase.rpc("create_notification", {
    p_user_id: userId,
    p_title: payload.title,
    p_body: payload.body,
    p_type: payload.type,
    p_pool_id: payload.poolId ?? null,
  });

  const prefs = await loadPreferences(supabase, userId, category);

  // 2. Email.
  const emailOn = prefs.email || LOCKED_EMAIL[category];
  if (emailOn) {
    await sendEmail(supabase, defaultEmailFor(userId, payload.type, payload));
  }

  // 3. SMS (skips automatically if the user has no usable phone).
  if (prefs.sms) {
    const text = (payload.sms ?? payload.body).replace(/\s+/g, " ").trim();
    await sendSms(supabase, { userId, text: text.slice(0, 155) });
  }

  // 4. Web push (skips automatically if no subscriptions / no VAPID keys).
  if (prefs.push) {
    const url = payload.url ?? (payload.poolId ? `/pools/${payload.poolId}` : "/");
    await sendPush(supabase, { userId, title: payload.title, body: payload.body, url });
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
  supabase: Kyemp3Client,
  role: "admin" | "staff",
  payload: RoleNotifyPayload
): Promise<void> {
  const { data: targets } = await supabase
    .from("profiles")
    .select("id")
    .eq("role", role);

  for (const t of targets ?? []) {
    await supabase.rpc("create_notification", {
      p_user_id: t.id,
      p_title: payload.title,
      p_body: payload.body,
      p_type: payload.type,
      p_pool_id: payload.poolId ?? null,
    });
    await sendEmail(supabase, defaultEmailFor(t.id, payload.type, payload));
  }
}

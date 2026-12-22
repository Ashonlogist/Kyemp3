// Shared SMS helper for the server.
// Provider: Hubtel (Ghana) — the dominant local bulk-SMS gateway, delivers to
// all Ghanaian networks. Uses Basic auth (ClientID:ClientSecret) against the
// classic v2 send-message endpoint. No-ops silently if credentials aren't set,
// so functions keep working before SMS is configured.
//
// Env vars:
//   HUBTEL_CLIENT_ID     — Hubtel developer ClientID
//   HUBTEL_CLIENT_SECRET — Hubtel developer ClientSecret
//   HUBTEL_SENDER_ID     — approved alphanumeric sender ID (<=11 chars, default "Kyemp3")
//   HUBTEL_SMS_URL       — optional override (some accounts get per-account hosts)

import type { Db } from "../db.ts";
import type { Env } from "../env.ts";
import { ghanaPhone } from "../../shared/phone.ts";

export interface SmsInput {
  userId: string;
  text: string;
}

export const canText = (env: Env) => Boolean(env.HUBTEL_CLIENT_ID && env.HUBTEL_CLIENT_SECRET);

/** Texts a number like +233244000000. True if Hubtel took the message. */
export async function textNumber(env: Env, phone: string, text: string): Promise<boolean> {
  if (!canText(env)) return false;
  try {
    const res = await fetch(env.HUBTEL_SMS_URL ?? "https://sms.hubtel.com/v2/messages/send", {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${env.HUBTEL_CLIENT_ID}:${env.HUBTEL_CLIENT_SECRET}`)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: env.HUBTEL_SENDER_ID ?? "Kyemp3", to: [phone.slice(1)], content: text }),
    });
    if (!res.ok) console.error("Hubtel SMS error:", await res.text());
    return res.ok;
  } catch (err: unknown) {
    console.error("SMS send failed:", err instanceof Error ? err.message : err);
    return false;
  }
}

// Send an SMS to a user (phone resolved from profiles.phone). Best-effort.
export async function sendSms(
  db: Db,
  input: SmsInput
): Promise<void> {
  if (!canText(db.env)) return;
  const { data: profile } = await db.from("profiles").select("phone").eq("id", input.userId).maybeSingle();
  const phone = ghanaPhone(profile?.phone);
  if (phone) await textNumber(db.env, phone, input.text);
}

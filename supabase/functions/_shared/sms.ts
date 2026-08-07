// Shared SMS helper for Supabase Edge Functions.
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

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

type Kyemp3Client = SupabaseClient<any, any, any, any, any>;

// Accepts "024XXXXXXX", "23324XXXXXXX", "+23324XXXXXXX", "244XXXXXXX" etc.
// Returns E.164 form for Hubtel ("23324XXXXXXX") or null if unusable.
export function normalizeGhanaPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^0-9]/g, "");
  if (digits.startsWith("00233")) digits = digits.slice(2);
  if (digits.startsWith("233")) return digits;
  if (digits.startsWith("0") && digits.length === 10) return "233" + digits.slice(1);
  if (digits.length === 9 && digits.startsWith("24")) return "233" + digits;
  return null;
}

export interface SmsInput {
  userId: string;
  text: string;
}

// Send an SMS to a user (phone resolved from profiles.phone). Best-effort.
export async function sendSms(
  supabase: Kyemp3Client,
  input: SmsInput
): Promise<void> {
  const clientId = Deno.env.get("HUBTEL_CLIENT_ID");
  const clientSecret = Deno.env.get("HUBTEL_CLIENT_SECRET");
  if (!clientId || !clientSecret) return;

  try {
    const { data: profile } = await supabase
      .from("profiles")
      .select("phone")
      .eq("id", input.userId)
      .maybeSingle();
    const phone = normalizeGhanaPhone(profile?.phone as string | null | undefined);
    if (!phone) return;

    const url = Deno.env.get("HUBTEL_SMS_URL") ?? "https://sms.hubtel.com/v2/messages/send";
    const from = Deno.env.get("HUBTEL_SENDER_ID") ?? "Kyemp3";
    const auth = btoa(`${clientId}:${clientSecret}`);

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [phone], content: input.text }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      console.error("Hubtel SMS error:", errBody);
    }
  } catch (err: unknown) {
    console.error("SMS send failed (non-fatal):", err instanceof Error ? err.message : err);
  }
}

// Shared Web Push helper for Supabase Edge Functions (browser push, VAPID-based).
// No-ops silently if VAPID keys aren't set. Stale subscriptions (HTTP 404/410)
// are removed from push_subscriptions so we don't keep pushing to dead endpoints.
//
// Env vars:
//   VAPID_PUBLIC_KEY  — public key, exposed to the client for subscription
//   VAPID_PRIVATE_KEY — private key, server secret only

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

type Kyemp3Client = SupabaseClient<any, any, any, any, any>;
import { setVapidDetails, sendNotification } from "npm:web-push@3.6.7";

export interface PushInput {
  userId: string;
  title: string;
  body: string;
  url?: string;
}

export async function sendPush(
  supabase: Kyemp3Client,
  input: PushInput
): Promise<void> {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) return;

  try {
    setVapidDetails("mailto:no-reply@ashonlogist.website", publicKey, privateKey);

    const { data: subs } = await supabase
      .from("push_subscriptions")
      .select("id, endpoint, keys_auth, keys_p256dh")
      .eq("user_id", input.userId);

    const payload = JSON.stringify({
      title: input.title,
      body: input.body,
      url: input.url ?? "/",
      icon: "/favicon.svg",
      badge: "/favicon.svg",
    });

    for (const sub of subs ?? []) {
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { auth: sub.keys_auth, p256dh: sub.keys_p256dh },
          },
          payload
        );
      } catch (err: unknown) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await supabase.from("push_subscriptions").delete().eq("id", sub.id);
        } else {
          console.error(
            "Web push failed (non-fatal):",
            err instanceof Error ? err.message : err
          );
        }
      }
    }
  } catch (err: unknown) {
    console.error("Web push send failed (non-fatal):", err instanceof Error ? err.message : err);
  }
}

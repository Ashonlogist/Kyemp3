// Browser notifications (Web Push). Skipped until VAPID_PUBLIC_KEY and
// VAPID_PRIVATE_KEY are set. Written with the Web Crypto built into Workers,
// following RFC 8291 (encryption) and RFC 8292 (VAPID).

import type { Db } from "../db.ts";

export interface PushInput { userId: string; title: string; body: string; url?: string }
interface Subscription { endpoint: string; keys_auth: string; keys_p256dh: string }

const utf8 = (s: string) => new TextEncoder().encode(s);
const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((p) => [...p]));
const CURVE = { name: "ECDH", namedCurve: "P-256" };

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

export async function encrypt(sub: Subscription, text: string): Promise<Uint8Array> {
  const theirs = unb64(sub.keys_p256dh);
  const pair = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]) as CryptoKeyPair;
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey("raw", theirs, CURVE, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, pair.privateKey, 256));
  const secret = await hkdf(unb64(sub.keys_auth), shared, join(utf8("WebPush: info\0"), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", await hkdf(salt, secret, utf8("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await hkdf(salt, secret, utf8("Content-Encoding: nonce\0"), 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(utf8(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

export async function vapidHeader(endpoint: string, publicKey: string, privateKey: string): Promise<string> {
  const raw = unb64(publicKey);
  const key = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", d: privateKey, x: b64(raw.slice(1, 33)), y: b64(raw.slice(33)),
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o: object) => b64(utf8(JSON.stringify(o)));
  const claim = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:no-reply@ashonlogist.website",
  })}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(claim));
  return `vapid t=${claim}.${b64(signature)}, k=${publicKey}`;
}

export async function sendPush(db: Db, input: PushInput): Promise<void> {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = db.env;
  if (!publicKey || !privateKey) return;
  const { data: subs } = await db.from("push_subscriptions").select("*").eq("user_id", input.userId);
  const message = JSON.stringify({ title: input.title, body: input.body, url: input.url ?? "/", icon: "/kyempe-icon-512.png", badge: "/kyempe-icon-512.png" });

  for (const sub of (subs ?? []) as (Subscription & { id: string })[]) {
    try {
      const res = await fetch(sub.endpoint, {
        method: "POST",
        headers: {
          Authorization: await vapidHeader(sub.endpoint, publicKey, privateKey),
          "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400",
        },
        body: await encrypt(sub, message),
      });
      // The browser unsubscribed or was wiped.
      if (res.status === 404 || res.status === 410) await db.from("push_subscriptions").delete().eq("id", sub.id);
      else if (!res.ok) console.error("Web push refused:", res.status);
    } catch (err) {
      console.error("Web push failed (non-fatal):", err);
    }
  }
}

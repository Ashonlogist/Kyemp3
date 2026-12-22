// "Continue with Google". The browser goes to Google and comes back with a
// one-time code, which the server swaps for the person's name and email.

import type { Db } from './db.ts'
import type { Env } from './env.ts'
import { randomToken, sha256 } from './http.ts'

export const canGoogle = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)

export interface Pending { google_id: string; email: string; name: string }

const TRIP = 'kyemp3_google_trip'
const PENDING = 'kyemp3_google_new'
const MINUTES = 30

export function readCookie(req: Request, name: string): string | undefined {
  return req.headers.get('Cookie')?.match(new RegExp(`(?:^|;\\s*)${name}=([0-9a-f]{64})(?:;|$)`))?.[1]
}

/** Out of reach of page scripts, and never sent along by other websites' forms. */
export function cookie(req: Request, name: string, value: string, seconds: number): string {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : ''
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`
}

export function redirect(to: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store' })
  for (const c of cookies) headers.append('Set-Cookie', c)
  return new Response(null, { status: 302, headers })
}

export const isLocal = (url: URL) => ['localhost', '127.0.0.1'].includes(url.hostname)
const returnTo = (req: Request) => `${new URL(req.url).origin}/api/auth/google/callback`

async function challenge(secret: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  return btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function goToGoogle(req: Request, env: Env): Promise<Response> {
  const here = new URL(req.url)
  // Google only returns people to the address it was told about.
  if (env.SITE_URL && !isLocal(here) && here.origin !== new URL(env.SITE_URL).origin) return redirect(`${new URL(env.SITE_URL).origin}/api/auth/google`)

  // One secret, kept in this browser. Google sees a hash of it on the way out, so
  // a stolen code is useless, and nobody can be signed in to someone else's account.
  const trip = randomToken()
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: returnTo(req), response_type: 'code', scope: 'openid email profile',
    state: await sha256(trip), code_challenge: await challenge(trip), code_challenge_method: 'S256', prompt: 'select_account',
  }).toString()
  return redirect(url.toString(), [cookie(req, TRIP, trip, 600)])
}

/** Who came back from Google, or null if anything about it is off. */
export async function whoCameBack(req: Request, env: Env): Promise<Pending | null> {
  const params = new URL(req.url).searchParams
  const trip = readCookie(req, TRIP)
  const code = params.get('code')
  if (!trip || !code || params.get('state') !== await sha256(trip)) return null

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: returnTo(req), grant_type: 'authorization_code', code_verifier: trip,
    }).toString(),
  })
  if (!res.ok) { console.error('Google refused the code:', res.status, await res.text()); return null }

  // Straight from Google over HTTPS, so the signature needs no separate check.
  const { id_token } = await res.json<{ id_token?: string }>()
  const part = id_token?.split('.')[1]
  if (!part) return null
  const bytes = Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  const who = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>
  const fromGoogle = ['https://accounts.google.com', 'accounts.google.com'].includes(String(who.iss))
  if (!fromGoogle || who.aud !== env.GOOGLE_CLIENT_ID || Number(who.exp) * 1000 < Date.now()) return null
  if (who.email_verified !== true || typeof who.email !== 'string' || typeof who.sub !== 'string') return null
  return { google_id: who.sub, email: who.email.toLowerCase(), name: typeof who.name === 'string' ? who.name.slice(0, 80) : '' }
}

export async function remember(db: Db, req: Request, who: Pending): Promise<string> {
  const token = randomToken()
  await db.sql('INSERT INTO google_pending (token_hash, google_id, email, name, expires_at) VALUES (?, ?, ?, ?, ?)',
    await sha256(token), who.google_id, who.email, who.name, new Date(Date.now() + MINUTES * 60_000).toISOString()).run()
  return cookie(req, PENDING, token, MINUTES * 60)
}

export async function pendingOf(db: Db, req: Request): Promise<Pending | null> {
  const token = readCookie(req, PENDING)
  if (!token) return null
  return db.sql('SELECT google_id, email, name FROM google_pending WHERE token_hash = ? AND expires_at > ?', await sha256(token), new Date().toISOString()).first<Pending>()
}

export const forget = async (db: Db, req: Request) => db.sql('DELETE FROM google_pending WHERE token_hash = ?', await sha256(readCookie(req, PENDING) ?? '')).run()

/** Connects Google once someone has proved the account with that email is theirs. */
export async function connect(db: Db, req: Request, userId: string): Promise<void> {
  const who = await pendingOf(db, req)
  if (!who) return
  await db.sql('UPDATE OR IGNORE users SET google_id = ? WHERE id = ? AND email = ? AND google_id IS NULL', who.google_id, userId, who.email).run()
  await db.sql('UPDATE profiles SET email_verified = 1 WHERE id = ? AND email = ?', userId, who.email).run()
  await forget(db, req)
}

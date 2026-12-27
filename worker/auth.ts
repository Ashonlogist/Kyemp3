// Accounts and sessions. The session token lives in a cookie page scripts can't
// read, and only its hash is stored.

import { ghanaPhone } from '../shared/phone.ts'
import { DbError } from '../shared/query.ts'
import { canEmail, newCode, sendConfirmCode, useConfirmCode } from './confirm.ts'
import { Db } from './db.ts'
import type { Env } from './env.ts'
import { canGoogle, connect, cookie, forget, goToGoogle, pendingOf, readCookie, redirect, remember, whoCameBack } from './google.ts'
import { hex, json, randomToken, sha256 } from './http.ts'
import { sendEmailTo } from './lib/email.ts'
import { canText, textCode } from './lib/sms.ts'
import type { Viewer } from './tables.ts'

const COOKIE = 'kyemp3_session'
const SESSION_DAYS = 60
const DAY = 86_400_000
// The most Workers allows. The count is stored with each hash, so it can be
// raised later without locking anyone out.
const ROUNDS = 100_000

const bad = (message: string, status = 400) => new DbError(message, 'auth', status)

// ── Passwords ──

async function derive(password: string, salt: Uint8Array, rounds: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256))
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `pbkdf2$${ROUNDS}$${hex(salt)}$${hex(await derive(password, salt, ROUNDS))}`
}

const NOBODY = `pbkdf2$${ROUNDS}$${'0'.repeat(32)}$${'0'.repeat(64)}`

async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [, rounds, salt, wanted] = stored.split('$')
  const saltBytes = Uint8Array.from(salt.match(/../g)!, h => parseInt(h, 16))
  const got = hex(await derive(password, saltBytes, Number(rounds)))
  let diff = got.length ^ wanted.length
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ wanted.charCodeAt(i)
  return diff === 0
}

function checkPassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 8) throw bad('Password must be at least 8 characters')
  if (password.length > 200) throw bad('That password is too long')
  return password
}

function checkEmail(email: unknown): string {
  const e = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (e.length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(e)) throw bad('Enter a valid email')
  return e
}

// ── Slowing down guessing ──

export async function limit(db: Db, key: string, max: number, minutes: number) {
  const since = new Date(Date.now() - minutes * 60_000).toISOString()
  // Counted and recorded together, so a burst can't slip past the count.
  const [, seen] = await db.env.DB.batch<{ n: number }>([
    db.sql('INSERT INTO auth_attempts (key) VALUES (?)', key),
    db.sql('SELECT COUNT(*) AS n FROM auth_attempts WHERE key = ? AND at > ?', key, since),
  ])
  if (seen.results[0].n > max) throw bad('Too many attempts. Wait a few minutes and try again.', 429)
}

export const cleanUp = (db: Db) => db.env.DB.batch([
  db.sql('DELETE FROM auth_attempts WHERE at < ?', new Date(Date.now() - DAY).toISOString()),
  db.sql('DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString()),
  db.sql('DELETE FROM password_resets WHERE expires_at < ?', new Date().toISOString()),
  db.sql('DELETE FROM google_pending WHERE expires_at < ?', new Date().toISOString()),
  db.sql('DELETE FROM sign_in_codes WHERE expires_at < ?', new Date().toISOString()),
  db.sql('DELETE FROM confirm_codes WHERE expires_at < ?', new Date().toISOString()),
  // Ones without a user are reports about codes.
  db.sql('DELETE FROM sms_messages WHERE created_at < ? OR (user_id IS NULL AND created_at < ?)', new Date(Date.now() - 90 * DAY).toISOString(), new Date(Date.now() - DAY).toISOString()),
])

// ── Sessions ──

/** Signs someone in on this browser. Returns the cookie to send back. */
async function newSession(db: Db, req: Request, userId: string): Promise<string> {
  const token = randomToken()
  await db.sql('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    await sha256(token), userId, new Date(Date.now() + SESSION_DAYS * DAY).toISOString()).run()
  return cookie(req, COOKIE, token, SESSION_DAYS * 86400)
}

async function startSession(db: Db, req: Request, userId: string): Promise<Response> {
  const set = await newSession(db, req, userId)
  return json({ user: await userInfo(db, userId) }, 200, { 'Set-Cookie': set })
}

const userInfo = (db: Db, id: string) => db.sql('SELECT id, email FROM users WHERE id = ?', id).first<{ id: string; email: string }>()

export async function viewerOf(req: Request, env: Env): Promise<Viewer | null> {
  const token = readCookie(req, COOKIE)
  if (!token) return null
  return env.DB.prepare(
    'SELECT p.id, p.role FROM sessions s JOIN profiles p ON p.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
  ).bind(await sha256(token), new Date().toISOString()).first<Viewer>()
}

export async function requireUser(req: Request, env: Env): Promise<Viewer> {
  const viewer = await viewerOf(req, env)
  if (!viewer) throw bad('Please sign in first', 401)
  return viewer
}

async function backFromGoogle(db: Db, req: Request, env: Env): Promise<Response> {
  // Pressed "Cancel" on Google's page.
  if (new URL(req.url).searchParams.get('error') === 'access_denied') return redirect('/auth')
  const who = await whoCameBack(req, env).catch(err => { console.error('Google sign-in failed:', err); return null })
  if (!who) return redirect('/auth?google=failed')

  const known = await db.sql('SELECT p.id, p.role FROM users u JOIN profiles p ON p.id = u.id WHERE u.google_id = ?', who.google_id).first<Viewer>()
  if (known) return redirect(known.role === 'admin' ? '/admin' : known.role === 'staff' ? '/staff' : '/', [await newSession(db, req, known.id)])

  // We never checked that whoever signed up with this email owns it. So an account
  // that has it already is only connected after its password, or a reset by email.
  const taken = await db.sql('SELECT 1 FROM users WHERE email = ?', who.email).first()
  return redirect(taken ? '/auth?google=connect' : '/auth?google=finish', [await remember(db, req, who)])
}

// ── Routes ──

export async function handleAuth(action: string, req: Request, env: Env): Promise<Response> {
  const db = new Db(env)
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local'

  if (action === 'session') {
    const viewer = await viewerOf(req, env)
    return json({ user: viewer ? await userInfo(db, viewer.id) : null })
  }
  if (action === 'options') return json({ codes: canText(env), google: canGoogle(env), emails: canEmail(env) })
  if (action.startsWith('google') && !canGoogle(env)) return redirect('/auth')
  if (action === 'google' && req.method === 'GET') return goToGoogle(req, env)
  if (action === 'google/callback' && req.method === 'GET') return backFromGoogle(db, req, env)
  if (action === 'google/pending' && req.method === 'GET') {
    const who = await pendingOf(db, req)
    return json({ pending: who && { email: who.email, name: who.name } })
  }
  if (req.method !== 'POST') return json({ error: 'Not found' }, 404)
  const body = await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>))

  switch (action) {
    case 'signup': {
      const email = checkEmail(body.email)
      const password = checkPassword(body.password)
      const name = typeof body.display_name === 'string' ? body.display_name.trim().slice(0, 80) : ''
      if (!name) throw bad('Please enter your name')
      const phone = ghanaPhone(body.phone as string)
      if (!phone) throw bad('Enter a valid Ghanaian phone number')
      await limit(db, `signup:${ip}`, 30, 60)

      const taken = await db.sql('SELECT u.email AS email FROM profiles p JOIN users u ON u.id = p.id WHERE u.email = ? OR p.phone = ?', email, phone).first<{ email: string }>()
      if (taken) throw bad(taken.email.toLowerCase() === email ? 'That email is already in use.' : 'That phone number is already in use.', 409)
      const id = crypto.randomUUID()
      try {
        await env.DB.batch([
          db.sql('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', id, email, await hashPassword(password)),
          db.sql('INSERT INTO profiles (id, email, phone, display_name) VALUES (?, ?, ?, ?)', id, email, phone, name),
        ])
      } catch (err) {
        if (String(err).includes('UNIQUE')) throw bad('That email or phone number is already in use.', 409)
        throw err
      }
      return startSession(db, req, id)
    }

    // The rest of what we need from someone new who came through Google.
    case 'google/finish': {
      const who = await pendingOf(db, req)
      if (!who) throw bad('That took too long. Press "Continue with Google" again.', 401)
      const name = typeof body.display_name === 'string' ? body.display_name.trim().slice(0, 80) : ''
      if (!name) throw bad('Please enter your name')
      const phone = ghanaPhone(body.phone as string)
      if (!phone) throw bad('Enter a valid Ghanaian phone number')
      await limit(db, `signup:${ip}`, 30, 60)
      if (await db.sql('SELECT 1 FROM profiles WHERE phone = ?', phone).first()) throw bad('That phone number is already in use.', 409)
      const id = crypto.randomUUID()
      try {
        await env.DB.batch([
          db.sql('INSERT INTO users (id, email, password_hash, google_id) VALUES (?, ?, ?, ?)', id, who.email, NOBODY, who.google_id),
          db.sql('INSERT INTO profiles (id, email, phone, display_name, email_verified) VALUES (?, ?, ?, ?, 1)', id, who.email, phone, name),
        ])
      } catch (err) {
        if (String(err).includes('UNIQUE')) throw bad('That email or phone number is already in use.', 409)
        throw err
      }
      await forget(db, req)
      return startSession(db, req, id)
    }

    case 'signin': {
      const login = typeof body.login === 'string' ? body.login.trim().toLowerCase() : ''
      const password = typeof body.password === 'string' ? body.password.slice(0, 200) : ''
      const phone = login.includes('@') ? null : ghanaPhone(login)
      await limit(db, `signin:${ip}`, 60, 15)
      await limit(db, `signin:${phone ?? login.slice(0, 254)}`, 10, 15)
      const user = await db.sql(
        `SELECT u.id, u.password_hash FROM users u JOIN profiles p ON p.id = u.id WHERE ${phone ? 'p.phone' : 'u.email'} = ?`, phone ?? login,
      ).first<{ id: string; password_hash: string }>()
      // Check something either way, so timing doesn't show who has an account.
      const ok = await passwordMatches(password, user?.password_hash ?? NOBODY)
      if (!user || !ok) throw bad('Wrong phone number/email or password', 401)
      await db.sql('DELETE FROM auth_attempts WHERE key = ?', `signin:${phone ?? login}`).run()
      await connect(db, req, user.id)
      return startSession(db, req, user.id)
    }

    case 'send-code': {
      const phone = ghanaPhone(body.phone as string)
      if (!phone) throw bad('Enter a valid Ghanaian phone number')
      if (!canText(env)) throw bad("Sign-in codes aren't set up yet. Use your password.", 503)
      await limit(db, `code:${ip}`, 20, 60)
      await limit(db, `code:${phone}`, 3, 30)
      // Admins and staff handle money and orders, so a stolen SIM isn't enough.
      if (await db.sql("SELECT 1 FROM profiles WHERE phone = ? AND role = 'member'", phone).first()) {
        const code = newCode()
        await db.sql(
          `INSERT INTO sign_in_codes (phone, code_hash, expires_at) VALUES (?, ?, ?)
           ON CONFLICT (phone) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0`,
          phone, await sha256(`${phone}:${code}`), new Date(Date.now() + 10 * 60_000).toISOString()).run()
        await textCode(db, phone, `${code} is your Kyemp3 sign-in code. It works for 10 minutes. Don't share it with anyone.`)
      }
      // The same answer either way, so this can't be used to look people up.
      return json({ ok: true })
    }

    case 'code': {
      const phone = ghanaPhone(body.phone as string)
      const code = typeof body.code === 'string' ? body.code.replace(/\D/g, '') : ''
      await limit(db, `try-code:${ip}`, 60, 15)
      const wrong = bad('That code is wrong or has expired', 401)
      if (!phone || code.length !== 6) throw wrong
      const now = new Date().toISOString()
      // Each try is counted before the code is compared: five, then it's dead.
      const live = await db.sql('UPDATE sign_in_codes SET tries = tries + 1 WHERE phone = ? AND tries < 5 AND expires_at > ? RETURNING code_hash', phone, now).first<{ code_hash: string }>()
      const given = await sha256(`${phone}:${code}`)
      if (live?.code_hash !== given) throw wrong
      const used = await db.sql('DELETE FROM sign_in_codes WHERE phone = ? AND code_hash = ? RETURNING phone', phone, given).first()
      const user = used && await db.sql("SELECT id FROM profiles WHERE phone = ? AND role = 'member'", phone).first<{ id: string }>()
      if (!user) throw wrong
      await db.sql('UPDATE profiles SET phone_verified = 1 WHERE id = ? AND phone = ?', user.id, phone).run()
      return startSession(db, req, user.id)
    }

    case 'confirm/send':
      await sendConfirmCode(db, env, await requireUser(req, env), ip, body.kind)
      return json({ ok: true })

    case 'confirm':
      await useConfirmCode(db, await requireUser(req, env), body.kind, body.code)
      return json({ ok: true })

    case 'signout': {
      const token = readCookie(req, COOKIE)
      if (token) await db.sql('DELETE FROM sessions WHERE token_hash = ?', await sha256(token)).run()
      return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, COOKIE, '', 0) })
    }

    case 'email': {
      const me = await requireUser(req, env)
      const email = checkEmail(body.email)
      await limit(db, `email:${me.id}`, 10, 60)
      const before = await db.sql('SELECT email, password_hash FROM users WHERE id = ?', me.id).first<{ email: string; password_hash: string }>()
      if (before!.password_hash === NOBODY) throw bad('You sign in with Google and have no password yet. Set one with "Forgot your password?" on the sign-in page first.', 403)
      // Whoever controls the email can reset the password, so ask for it here.
      if (typeof body.password !== 'string' || !await passwordMatches(body.password.slice(0, 200), before!.password_hash)) throw bad('Enter your current password to change your email', 403)
      if (await db.sql('SELECT 1 FROM users WHERE email = ? AND id <> ?', email, me.id).first()) throw bad('That email is already in use', 409)
      await env.DB.batch([
        db.sql('UPDATE users SET email = ? WHERE id = ?', email, me.id),
        db.sql('UPDATE profiles SET email = ? WHERE id = ?', email, me.id),
        // Links already sent to the old address stop working.
        db.sql('DELETE FROM password_resets WHERE user_id = ?', me.id),
      ])
      if (before!.email !== email) await sendEmailTo(env, before!.email, {
        subject: 'Your Kyemp3 email was changed',
        title: 'Your email was changed',
        body: `Your account now uses ${email}. If this wasn't you, email support@kyemp3.store straight away.`,
      })
      return json({ ok: true })
    }

    case 'forgot': {
      const login = typeof body.login === 'string' ? body.login.trim().toLowerCase() : ''
      const phone = login.includes('@') ? null : ghanaPhone(login)
      if (!phone && !login.includes('@')) throw bad('Enter your phone number or email')
      await limit(db, `forgot:${ip}`, 20, 60)
      await limit(db, `forgot:${phone ?? login.slice(0, 254)}`, 3, 60)
      if (!env.RESEND_KEY) throw bad("Password reset emails aren't set up yet. Please contact support.", 503)
      const user = await db.sql(
        `SELECT u.id, u.email FROM users u JOIN profiles p ON p.id = u.id WHERE ${phone ? 'p.phone' : 'u.email'} = ?`, phone ?? login,
      ).first<{ id: string; email: string }>()
      if (user) {
        const token = randomToken()
        await db.sql('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
          await sha256(token), user.id, new Date(Date.now() + 3_600_000).toISOString()).run()
        await sendEmailTo(env, user.email, {
          subject: 'Reset your Kyemp3 password',
          title: 'Reset your password',
          body: "Use the button below to choose a new password. It works once, for the next hour. If you didn't ask for this, you can ignore it.",
          // After the #, so the token never reaches a server log.
          action: { label: 'Choose a new password', url: `/reset-password#${token}` },
        })
      }
      // The same answer either way, so this can't be used to look people up.
      return json({ ok: true })
    }

    case 'reset': {
      const password = checkPassword(body.password)
      await limit(db, `reset:${ip}`, 20, 60)
      const used = await db.sql('DELETE FROM password_resets WHERE token_hash = ? RETURNING user_id, expires_at', await sha256(String(body.token ?? '')))
        .first<{ user_id: string; expires_at: string }>()
      if (!used || used.expires_at < new Date().toISOString()) throw bad('This link has expired. Ask for a new one.')
      await env.DB.batch([
        db.sql('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(password), used.user_id),
        // They could only have the link by opening that email.
        db.sql('UPDATE profiles SET email_verified = 1 WHERE id = ?', used.user_id),
        db.sql('DELETE FROM sessions WHERE user_id = ?', used.user_id),
        db.sql('DELETE FROM password_resets WHERE user_id = ?', used.user_id),
      ])
      await connect(db, req, used.user_id)
      return startSession(db, req, used.user_id)
    }
  }
  return json({ error: 'Not found' }, 404)
}

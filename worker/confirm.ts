// Confirming that a phone number and email belong to the person who gave them,
// with a 6-digit code sent to each.

import { DbError } from '../shared/query.ts'
import { limit } from './auth.ts'
import type { Db } from './db.ts'
import type { Env } from './env.ts'
import { sha256 } from './http.ts'
import { sendEmailTo } from './lib/email.ts'
import { canText, textNumber } from './lib/sms.ts'
import type { Viewer } from './tables.ts'

type Kind = 'phone' | 'email'
const MINUTE = 60_000
const LASTS = 10 * MINUTE

const bad = (message: string, status = 400) => new DbError(message, 'auth', status)
export const canEmail = (env: Env) => Boolean(env.RESEND_KEY)
const canSend = (env: Env, kind: Kind) => kind === 'phone' ? canText(env) : canEmail(env)

export const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')

function kindOf(value: unknown): Kind {
  if (value !== 'phone' && value !== 'email') throw bad('Choose your phone or email')
  return value
}

const contact = (db: Db, id: string, kind: Kind) =>
  db.sql(`SELECT ${kind} AS address, ${kind}_verified AS done FROM profiles WHERE id = ?`, id).first<{ address: string | null; done: number }>()

/** Tied to the address, so a code sent to an old number can't confirm a new one. */
const hashOf = (me: Viewer, kind: Kind, address: string, code: string) => sha256(`${me.id}:${kind}:${address}:${code}`)

export async function sendConfirmCode(db: Db, env: Env, me: Viewer, ip: string, value: unknown): Promise<void> {
  const kind = kindOf(value)
  if (!canSend(env, kind)) throw bad(`We can't confirm ${kind === 'phone' ? 'phone numbers' : 'emails'} yet`, 503)
  const { address, done } = (await contact(db, me.id, kind))!
  if (!address) throw bad(`Add your ${kind === 'phone' ? 'phone number' : 'email'} to your profile first`)
  if (done) return

  await limit(db, `confirm:${ip}`, 40, 60)
  await limit(db, `confirm:${kind}:${me.id}`, 5, 60)
  // Shared with sign-in codes, so one number never gets a flood of texts.
  await limit(db, kind === 'phone' ? `code:${address}` : `confirm:${address}`, kind === 'phone' ? 3 : 5, 30)

  const code = newCode()
  await db.sql(
    `INSERT INTO confirm_codes (user_id, kind, code_hash, expires_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, kind) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0`,
    me.id, kind, await hashOf(me, kind, address, code), new Date(Date.now() + LASTS).toISOString()).run()
  const sent = kind === 'phone'
    ? await textNumber(env, address, `${code} confirms your phone number on Kyemp3. It works for 10 minutes. Don't share it with anyone.`)
    : await sendEmailTo(env, address, {
        type: 'confirm', subject: `${code} is your Kyemp3 code`, title: `Your code is ${code}`,
        body: "Enter it on Kyemp3 to confirm your email. It works for 10 minutes. If you didn't ask for this, you can ignore it.",
      })
  if (!sent) throw bad("We couldn't send the code. Please try again in a few minutes.", 502)
}

export async function useConfirmCode(db: Db, me: Viewer, value: unknown, typed: unknown): Promise<void> {
  const kind = kindOf(value)
  const code = typeof typed === 'string' ? typed.replace(/\D/g, '') : ''
  await limit(db, `try-confirm:${me.id}`, 30, 15)
  const wrong = bad('That code is wrong or has expired')
  const { address } = (await contact(db, me.id, kind))!
  if (!address || code.length !== 6) throw wrong
  // Each try is counted before the code is compared: five, then it's dead.
  const live = await db.sql('UPDATE confirm_codes SET tries = tries + 1 WHERE user_id = ? AND kind = ? AND tries < 5 AND expires_at > ? RETURNING code_hash',
    me.id, kind, new Date().toISOString()).first<{ code_hash: string }>()
  if (live?.code_hash !== await hashOf(me, kind, address, code)) throw wrong
  await db.env.DB.batch([
    // Only if it's still the address the code went to.
    db.sql(`UPDATE profiles SET ${kind}_verified = 1 WHERE id = ? AND ${kind} = ?`, me.id, address),
    db.sql('DELETE FROM confirm_codes WHERE user_id = ? AND kind = ?', me.id, kind),
  ])
}

/** Before an ID check. Only asks for what we're able to confirm. */
export async function needConfirmed(db: Db, env: Env, me: Viewer): Promise<void> {
  for (const kind of ['phone', 'email'] as const) {
    if (canSend(env, kind) && !(await contact(db, me.id, kind))?.done) throw bad(`Confirm your ${kind === 'phone' ? 'phone number' : 'email'} first`, 403)
  }
}

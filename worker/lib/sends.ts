// Texts admins send to members. They're queued first, then sent a few at a time:
// the admin page keeps it going, and the schedule finishes what a closed tab left.

import type { Audience, SendKind } from '../../shared/sms.ts'
import { ghanaPhone } from '../../shared/phone.ts'
import type { Db } from '../db.ts'
import { textMember } from './sms.ts'

const AT_ONCE = 4

export interface Reach { ids: string[]; left_out: { no_number: number; unconfirmed: number; confirmed: number; opted_out: number; reminded: number } }

const WHO: Record<Audience, string> = {
  everyone: '?1 IS ?1',
  organizers: '?1 IS ?1 AND p.id IN (SELECT organizer_id FROM pools)',
  pool: "p.id IN (SELECT user_id FROM pool_contributions WHERE pool_id = ?1 AND status = 'confirmed')",
  people: 'p.id IN (SELECT value FROM json_each(?1))',
}

interface Person { id: string; phone: string | null; confirmed: number; opted_out: number; reminded: number }
const PERSON = `SELECT p.id, p.phone, p.phone_verified AS confirmed,
  EXISTS (SELECT 1 FROM sms_opt_outs o WHERE o.user_id = p.id) AS opted_out,
  EXISTS (SELECT 1 FROM sms_send_people x JOIN sms_sends s ON s.id = x.send_id
    WHERE x.user_id = p.id AND s.kind = 'confirm' AND x.status NOT IN ('failed', 'skipped') AND s.created_at > ?2 AND s.id IS NOT ?3) AS reminded
  FROM profiles p`
const dayAgo = () => new Date(Date.now() - 24 * 60 * 60_000).toISOString()

/** Why somebody can't get this kind of text, if they can't. */
function reason(kind: SendKind, p: Person): keyof Reach['left_out'] | null {
  if (!ghanaPhone(p.phone)) return 'no_number'
  if (kind === 'confirm') return p.confirmed ? 'confirmed' : p.reminded ? 'reminded' : null
  if (!p.confirmed) return 'unconfirmed'
  return kind === 'promo' && p.opted_out ? 'opted_out' : null
}

export async function reach(db: Db, kind: SendKind, audience: Audience, target: string | null): Promise<Reach> {
  const { results } = await db.sql(`${PERSON} WHERE ${WHO[audience]}`, target, dayAgo(), null).all<Person>()
  const out: Reach = { ids: [], left_out: { no_number: 0, unconfirmed: 0, confirmed: 0, opted_out: 0, reminded: 0 } }
  for (const p of results) {
    const why = reason(kind, p)
    if (why) out.left_out[why]++
    else out.ids.push(p.id)
  }
  return out
}

/** Sends what's waiting, for one send or all of them, until it's done or time is up. */
export async function sendWaiting(db: Db, sendId: string | null, forMs: number): Promise<void> {
  const stop = Date.now() + forMs
  const now = () => new Date().toISOString()
  const settle = (send: string, user: string, status: string, error: string | null) =>
    db.sql('UPDATE sms_send_people SET status = ?, error = ?, updated_at = ? WHERE send_id = ? AND user_id = ?', status, error, now(), send, user).run()

  const worker = async () => {
    while (Date.now() < stop) {
      // Claimed in one statement, so nobody is texted twice.
      const next = await db.sql(
        `UPDATE sms_send_people SET status = 'sending', updated_at = ?1
         WHERE rowid = (SELECT rowid FROM sms_send_people WHERE status = 'waiting' AND (?2 IS NULL OR send_id = ?2) ORDER BY rowid LIMIT 1) AND status = 'waiting'
         RETURNING send_id, user_id`, now(), sendId).first<{ send_id: string; user_id: string }>()
      if (!next) return
      const send = (await db.sql('SELECT kind, text FROM sms_sends WHERE id = ?', next.send_id).first<{ kind: SendKind; text: string }>())!
      // They may have opted out or changed their number since it was queued.
      const p = await db.sql(`${PERSON} WHERE p.id = ?1`, next.user_id, dayAgo(), next.send_id).first<Person>()
      if (!p || reason(send.kind, p)) { await settle(next.send_id, next.user_id, 'skipped', null); continue }
      const { status, error, broke } = await textMember(db, ghanaPhone(p.phone)!, send.text)
      await settle(next.send_id, next.user_id, status, error)
      // No credit for one means none for the rest.
      if (broke) await db.sql("UPDATE sms_send_people SET status = 'failed', error = 'Not enough Kebsend credit', updated_at = ? WHERE send_id = ? AND status = 'waiting'", now(), next.send_id).run()
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))
}

/** For the schedule. */
export async function finishSends(db: Db): Promise<void> {
  // The server stopped while these were going out. They may have arrived, so don't repeat them.
  await db.sql("UPDATE sms_send_people SET status = 'pending', error = 'Stopped halfway' WHERE status = 'sending' AND updated_at < ?", new Date(Date.now() - 5 * 60_000).toISOString()).run()
  await sendWaiting(db, null, 5 * 60_000)
}

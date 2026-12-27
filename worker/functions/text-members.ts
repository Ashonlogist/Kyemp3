// The admin page for texting members (src/components/AdminTexts.tsx).

import { MAX_SEND, sendText, smsParts, type Audience, type SendKind } from '../../shared/sms.ts'
import { requireUser } from '../auth.ts'
import { Db } from '../db.ts'
import type { Env } from '../env.ts'
import { json } from '../http.ts'
import { reach, sendWaiting } from '../lib/sends.ts'
import { canText, smsBalance } from '../lib/sms.ts'

const KINDS = ['news', 'promo', 'confirm']
const AUDIENCES = ['everyone', 'organizers', 'pool', 'people']

export default async function handler(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env)
  if (user.role !== 'admin') throw new Error('Admin only')
  const db = new Db(env)
  const body = await req.json<Record<string, unknown>>()

  switch (body.action) {
    case 'preview': {
      const { ids, left_out, text } = await plan(db, body)
      return json({ people: ids.length, left_out, credits: ids.length * smsParts(text), balance: await smsBalance(env) })
    }

    case 'start': {
      if (!canText(env)) throw new Error("Texting isn't set up yet")
      const id = body.id
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw new Error('Bad request')
      // Pressed twice, or sent again after a lost connection.
      if (await db.sql('SELECT 1 FROM sms_sends WHERE id = ?', id).first()) return json(await progress(db, id))

      const { kind, audience, target, text, ids } = await plan(db, body)
      if (!text) throw new Error('Write a message first')
      if (text.length > MAX_SEND) throw new Error('That message is too long')
      if (ids.length === 0) throw new Error('Nobody can get this text')
      if (ids.length !== body.people) throw new Error('The number of people just changed. Check it and send again.')
      const balance = await smsBalance(env)
      const credits = ids.length * smsParts(text)
      if (balance !== null && balance < credits) throw new Error(`This needs ${credits} credits and Kebsend has ${balance}. Top up first.`)

      await env.DB.batch([
        db.sql('INSERT INTO sms_sends (id, kind, audience, pool_id, text, sent_by, sent_by_name) VALUES (?1, ?2, ?3, ?4, ?5, ?6, (SELECT display_name FROM profiles WHERE id = ?6))',
          id, kind, audience, audience === 'pool' ? target : null, text, user.id),
        db.sql('INSERT INTO sms_send_people (send_id, user_id) SELECT ?, value FROM json_each(?)', id, JSON.stringify(ids)),
      ])
      return json(await progress(db, id))
    }

    // The page asks for this again and again until nobody is waiting.
    case 'continue': {
      const id = String(body.id)
      await sendWaiting(db, id, 10_000)
      return json(await progress(db, id))
    }

    case 'history': {
      const { results } = await db.sql(`${COUNTS} GROUP BY s.id ORDER BY s.created_at DESC LIMIT 30`).all()
      const { results: failed } = await db.sql(
        `SELECT x.send_id, p.display_name AS name, x.error FROM sms_send_people x JOIN profiles p ON p.id = x.user_id
         WHERE x.status = 'failed' AND x.send_id IN (SELECT id FROM sms_sends ORDER BY created_at DESC LIMIT 30) LIMIT 200`).all()
      return json({ sends: results, failed })
    }
  }
  throw new Error('Unknown action')
}

const COUNTS = `SELECT s.id, s.kind, s.audience, s.text, s.sent_by_name, s.created_at, l.title AS pool_title, COUNT(x.user_id) AS people,
  COALESCE(SUM(x.status IN ('waiting', 'sending')), 0) AS waiting, COALESCE(SUM(x.status = 'sent'), 0) AS sent, COALESCE(SUM(x.status = 'pending'), 0) AS unsure,
  COALESCE(SUM(x.status = 'failed'), 0) AS failed, COALESCE(SUM(x.status = 'skipped'), 0) AS skipped
  FROM sms_sends s LEFT JOIN sms_send_people x ON x.send_id = s.id LEFT JOIN pools l ON l.id = s.pool_id`

const progress = (db: Db, id: string) => db.sql(`${COUNTS} WHERE s.id = ? GROUP BY s.id`, id).first()

/** Who would get it and what it would say. The server decides both, not the page. */
async function plan(db: Db, body: Record<string, unknown>) {
  if (!KINDS.includes(body.kind as string) || !AUDIENCES.includes(body.audience as string)) throw new Error('Bad request')
  const kind = body.kind as SendKind
  const audience = body.audience as Audience
  let target: string | null = null
  if (audience === 'pool') {
    if (typeof body.pool_id !== 'string' || !body.pool_id) throw new Error('Choose a pool')
    target = body.pool_id
  } else if (audience === 'people') {
    if (!Array.isArray(body.user_ids) || !body.user_ids.every(i => typeof i === 'string')) throw new Error('Choose who to text')
    target = JSON.stringify(body.user_ids)
  }
  const text = sendText(kind, typeof body.body === 'string' ? body.body : '', new URL(db.env.SITE_URL!).host)
  return { kind, audience, target, text, ...await reach(db, kind, audience, target) }
}

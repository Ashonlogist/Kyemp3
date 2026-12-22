import { requireUser } from '../auth.ts'
import { Db } from '../db.ts'
import type { Env } from '../env.ts'
import { json } from '../http.ts'
import { notifyRole, notifyUser } from '../lib/notify.ts'
import { STAGES, stageIndex } from '../../shared/tracking.ts'

/** Moves an order along, or changes the note on the step it's at. */
export default async function handler(req: Request, env: Env): Promise<Response> {
  const db = new Db(env)
  const user = await requireUser(req, env)
  const { pool_id, stage, note, expected_at } = await req.json<Record<string, unknown>>()
  const step = stageIndex(stage)
  if (typeof pool_id !== 'string' || step < 0) throw new Error('Choose where the order is')

  const { data: pool } = await db.from('pools').select('id, title, status, pool_type, organizer_id').eq('id', pool_id).maybeSingle()
  if (!pool) throw new Error('Pool not found')
  if (pool.organizer_id !== user.id && user.role === 'member') throw new Error('Only the organizer or staff can update this')
  if (pool.pool_type !== 'product' || pool.status !== 'purchased') throw new Error('You can update this once the order is placed')

  const words = typeof note === 'string' ? note.trim().slice(0, 500) : ''
  const date = expected_at ? new Date(String(expected_at)) : null
  if (date && isNaN(+date)) throw new Error('Check the expected date')
  const expected = date && STAGES[step].key !== 'ready' ? date.toISOString() : null
  const now = new Date().toISOString()

  // In one statement, so two updates at once can't move it backwards.
  const later = STAGES.slice(step + 1).map(s => s.key)
  const before = await db.sql('SELECT 1 FROM pool_tracking WHERE pool_id = ? AND stage = ?', pool_id, stage).first()
  const { meta } = await db.sql(
    `INSERT INTO pool_tracking (pool_id, stage, note, expected_at, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM pool_tracking WHERE pool_id = ? AND stage IN (SELECT value FROM json_each(?)))
     ON CONFLICT (pool_id, stage) DO UPDATE SET note = excluded.note, expected_at = excluded.expected_at, updated_at = excluded.updated_at`,
    pool_id, stage, words, expected, now, now, pool_id, JSON.stringify(later)).run()
  if (meta.changes === 0) throw new Error("This order is already further along. It can't go back a step.")

  const { title, body } = STAGES[step]
  const when = expected ? ` Expected in Ghana around ${new Date(expected).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}.` : ''
  const message = `"${pool.title}": ${before && words ? words : body}${!before && words ? ` ${words}` : ''}${when}`
  const { data: members } = await db.from('pool_contributions').select('user_id').eq('pool_id', pool_id).eq('status', 'confirmed')
  for (const m of members ?? []) {
    await notifyUser(db, m.user_id as string, 'payments', {
      title: before ? 'News about your order' : title, body: message, type: 'pool_tracking', poolId: pool_id,
      email: { subject: `${title}: "${pool.title}"`, title, body: message, action: { label: 'Follow your order', url: `/pools/${pool_id}` } },
    })
  }
  if (!before && stage === 'ready') await notifyRole(db, 'staff', {
    title: 'Orders to hand over', body: `"${pool.title}" has arrived. Set pickup or delivery for each order.`, type: 'fulfillment_ready', poolId: pool_id,
    email: { subject: `"${pool.title}" is ready to hand over`, action: { label: 'Open orders', url: '/staff' } },
  })
  return json({ ok: true, stage })
}

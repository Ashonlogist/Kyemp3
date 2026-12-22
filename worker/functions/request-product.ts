import { limit, requireUser } from '../auth.ts'
import { Db } from '../db.ts'
import type { Env } from '../env.ts'
import { json } from '../http.ts'
import { findLink, linkKey } from '../../shared/link.ts'

/** Asks for a product. If somebody already has, this adds a vote to theirs. */
export default async function handler(req: Request, env: Env): Promise<Response> {
  const db = new Db(env)
  const user = await requireUser(req, env)
  const body = await req.json<Record<string, unknown>>()
  const url = findLink(body.link)
  if (!url || url.toString().length > 2000) throw new Error("That doesn't look like a product link")
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : ''
  if (!title) throw new Error('Say what the product is')
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : ''
  const image = body.image_url ? findLink(body.image_url)?.toString() ?? null : null
  await limit(db, `request:${user.id}`, 20, 24 * 60)

  const key = linkKey(url)
  const id = crypto.randomUUID()
  // If two people ask at once, the second one's insert does nothing and they vote.
  const [added] = await env.DB.batch([
    db.sql('INSERT INTO product_requests (id, user_id, title, note, link, link_key, image_url) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (link_key) DO NOTHING', id, user.id, title, note, url.toString(), key, image),
    db.sql('INSERT INTO product_request_votes (request_id, user_id) SELECT id, ? FROM product_requests WHERE link_key = ? AND pool_id IS NULL ON CONFLICT DO NOTHING', user.id, key),
  ])
  const saved = await db.sql('SELECT id, pool_id FROM product_requests WHERE link_key = ?', key).first<{ id: string; pool_id: string | null }>()
  return json({ id: saved!.id, pool_id: saved!.pool_id, already: added.meta.changes === 0 })
}

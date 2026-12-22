import { limit, requireUser } from '../auth.ts'
import { Db } from '../db.ts'
import type { Env } from '../env.ts'
import { json } from '../http.ts'
import { readPage } from '../lib/read-page.ts'
import { findLink } from '../../shared/link.ts'

/** Fills in a pool or a request from a product link. */
export default async function handler(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env)
  const url = findLink((await req.json<{ link?: unknown }>()).link)
  if (!url) throw new Error("That doesn't look like a product link")
  await limit(new Db(env), `link:${user.id}`, 40, 60)
  return json(await readPage(url))
}

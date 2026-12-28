// People are told their ID photos go 7 days after we decide. This keeps that promise.

import type { Db } from '../db.ts'
import type { Env } from '../env.ts'

const KEEP = 7 * 24 * 60 * 60_000
const keyOf = (url: string | null) => url?.startsWith('/api/files/kyc/') ? url.slice('/api/files/'.length) : null

export async function clearIdPhotos(db: Pick<Db, 'sql'>, env: Pick<Env, 'FILES'>): Promise<void> {
  const cutoff = Date.now() - KEEP
  const { results } = await db.sql('SELECT id, id_document_url, selfie_url, status, reviewed_at FROM verification_requests WHERE id_document_url IS NOT NULL OR selfie_url IS NOT NULL')
    .all<{ id: string; id_document_url: string | null; selfie_url: string | null; status: string; reviewed_at: string | null }>()
  const inUse = new Set<string>()
  const old = new Set<string>()
  const done: string[] = []
  for (const r of results) {
    const expired = r.status !== 'pending' && r.reviewed_at !== null && Date.parse(r.reviewed_at) < cutoff
    if (expired) done.push(r.id)
    for (const key of [keyOf(r.id_document_url), keyOf(r.selfie_url)]) if (key) (expired ? old : inUse).add(key)
  }
  // Photos nobody ever sent in, or left by a deleted account.
  let cursor: string | undefined
  do {
    const page = await env.FILES.list({ prefix: 'kyc/', cursor })
    for (const file of page.objects) if (file.uploaded.getTime() < cutoff) old.add(file.key)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)

  const gone = [...old].filter(key => !inUse.has(key))
  for (let i = 0; i < gone.length; i += 1000) await env.FILES.delete(gone.slice(i, i + 1000))
  if (done.length) await db.sql('UPDATE verification_requests SET id_document_url = NULL, selfie_url = NULL WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(done)).run()
}

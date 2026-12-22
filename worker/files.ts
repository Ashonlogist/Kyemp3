// Photo uploads, kept in R2. Pictures for posts and profiles are public;
// identity documents only open for their owner and admins.

import { viewerOf, requireUser } from './auth.ts'
import type { Env } from './env.ts'
import { json } from './http.ts'

const MAX_BYTES = 10 * 1024 * 1024
// No SVG: it can carry scripts, and would run them on our own address.
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/avif': 'avif' }

export async function handleFiles(path: string, req: Request, env: Env): Promise<Response> {
  if (req.method === 'POST') {
    const me = await requireUser(req, env)
    const folder = path === 'kyc' ? 'kyc' : path === 'public' ? 'public' : null
    if (!folder) return json({ error: 'Not found' }, 404)
    const type = req.headers.get('Content-Type') ?? ''
    if (!Object.hasOwn(TYPES, type)) return json({ error: 'Please choose a photo (JPG, PNG, WebP or GIF)' }, 415)
    if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BYTES) return json({ error: 'Image must be under 10MB' }, 413)
    const bytes = await req.arrayBuffer()
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return json({ error: 'Image must be under 10MB' }, 413)
    const key = `${folder}/${me.id}/${crypto.randomUUID()}.${TYPES[type]}`
    await env.FILES.put(key, bytes, { httpMetadata: { contentType: type } })
    return json({ url: `/api/files/${key}` })
  }

  const [folder, owner] = path.split('/')
  if (folder === 'kyc') {
    const me = await viewerOf(req, env)
    if (!me || (me.id !== owner && me.role !== 'admin')) return json({ error: 'Not found' }, 404)
  } else if (folder !== 'public') return json({ error: 'Not found' }, 404)

  const file = await env.FILES.get(path)
  if (!file) return json({ error: 'Not found' }, 404)
  return new Response(file.body, {
    headers: {
      'Content-Type': file.httpMetadata?.contentType ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      // Names are random and never reused, so public ones can be kept for good.
      'Cache-Control': folder === 'kyc' ? 'private, no-store' : 'public, max-age=31536000, immutable',
    },
  })
}

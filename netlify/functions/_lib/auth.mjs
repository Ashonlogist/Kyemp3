import crypto from 'node:crypto'

let jwksCache = null

function encodeDerInt(buf) {
  let i = 0
  while (i < buf.length - 1 && buf[i] === 0) i++
  const b = buf.subarray(i)
  if (b[0] & 0x80) return Buffer.concat([Buffer.from([0x02, b.length + 1, 0x00]), b])
  return Buffer.concat([Buffer.from([0x02, b.length]), b])
}

function rawEcdsaSigToDer(sig) {
  const half = sig.length / 2
  const r = encodeDerInt(sig.subarray(0, half))
  const s = encodeDerInt(sig.subarray(half))
  const body = Buffer.concat([r, s])
  return Buffer.concat([Buffer.from([0x30, body.length]), body])
}

export async function verifyToken(token) {
  const [h, p, sig] = token.split('.')
  if (!h || !p || !sig) return { error: 'Malformed token' }

  let header, payload
  try {
    header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'))
    payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'))
  } catch {
    return { error: 'Token parse error' }
  }
  if (payload.exp && payload.exp * 1000 < Date.now()) return { error: 'Token expired' }

  // Path 1: legacy HS256 projects with SUPABASE_JWT_SECRET
  const secret = process.env.SUPABASE_JWT_SECRET
  if (secret && header.alg === 'HS256') {
    const expected = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')
    return expected === sig
      ? { payload }
      : { error: 'Token signature mismatch (wrong SUPABASE_JWT_SECRET)' }
  }

  // Path 2: ES256 projects via the public JWKS endpoint
  try {
    if (!jwksCache) {
      const res = await fetch(`${process.env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`)
      if (!res.ok) return { error: `JWKS fetch failed (HTTP ${res.status})` }
      jwksCache = (await res.json()).keys ?? []
    }
    const key = jwksCache.find(k => k.kid === header.kid)
    if (!key) return { error: `No JWKS key for kid ${header.kid}` }
    const publicKey = crypto.createPublicKey({ key, format: 'jwk' })
    const derSig = rawEcdsaSigToDer(Buffer.from(sig, 'base64url'))
    const valid = crypto.verify('sha256', Buffer.from(`${h}.${p}`), publicKey, derSig)
    return valid ? { payload } : { error: 'JWKS signature verification failed' }
  } catch (e) {
    return { error: `JWKS verify error: ${e instanceof Error ? e.message : e}` }
  }
}

export function bearerToken(event) {
  const authHeader = event.headers?.authorization ?? ''
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
}

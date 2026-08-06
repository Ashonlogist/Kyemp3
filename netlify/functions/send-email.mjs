import { createClient } from '@supabase/supabase-js'
import crypto from 'node:crypto'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json',
}

const SENDER = process.env.EMAIL_FROM ?? 'Kyemp3 <no-reply@ashonlogist.website>'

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

async function verifyToken(token) {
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

function buildHtml({ title, body, rows, action }) {
  const rowHtml = (rows ?? [])
    .map(r => `
      <tr>
        <td style="padding:8px 0;font-size:13px;color:#64748b;border-bottom:1px solid #eef1f5">${r.label}</td>
        <td style="padding:8px 0;font-size:13px;color:#0f172a;font-weight:600;text-align:right;border-bottom:1px solid #eef1f5">${r.value}</td>
      </tr>`)
    .join('')

  const actionHtml = action
    ? `<a href="${action.url}" style="display:inline-block;margin-top:20px;background:#166534;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px">${action.label}</a>`
    : ''

  return `
  <div style="background:#f4f5f7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb">
      <div style="background:linear-gradient(135deg,#166534,#0f766e);padding:24px 28px">
        <div style="color:#ffffff;font-size:20px;font-weight:800;letter-spacing:-0.02em">Kyemp3</div>
        <div style="color:#d1fae5;font-size:12px;margin-top:2px">Ghana's social group-buying platform</div>
      </div>
      <div style="padding:28px">
        <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;line-height:1.35">${title}</h2>
        <p style="margin:0 0 8px;font-size:14px;color:#334155;line-height:1.6">${body}</p>
        ${rowHtml ? `<table style="width:100%;margin-top:14px;border-collapse:collapse">${rowHtml}</table>` : ''}
        ${actionHtml}
      </div>
      <div style="padding:16px 28px;border-top:1px solid #eef1f5">
        <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.5">
          You're receiving this because you have an account on Kyemp3.<br/>
          Questions? Reply to this email and the team will get back to you.
        </p>
      </div>
    </div>
  </div>`
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' }
  }
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) }
  }

  try {
    const authHeader = event.headers?.authorization ?? ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
    const result = await verifyToken(token)
    if (!result?.payload?.sub) {
      const reason = result?.error ?? 'Missing authorization header'
      return { statusCode: 401, headers, body: JSON.stringify({ error: `Unauthorized: ${reason}` }) }
    }

    const body = JSON.parse(event.body ?? '{}')
    const { userId, type = 'info', subject, title, body: emailBody = '', rows, action } = body

    if (!userId || !subject || !title) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'userId, subject and title are required' }) }
    }

    const apiKey = process.env.RESEND_API_KEY
    if (!apiKey) {
      return { statusCode: 500, headers, body: JSON.stringify({ error: 'RESEND_API_KEY not configured' }) }
    }

    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

    let email = null
    let displayName = null

    const { data: profile } = await supabase
      .from('profiles')
      .select('email, display_name')
      .eq('id', userId)
      .maybeSingle()

    email = profile?.email ?? null
    displayName = profile?.display_name ?? null

    // Fall back to auth.users email (always populated at signup)
    if (!email) {
      try {
        const { data: authUser } = await supabase
          .from('auth.users')
          .select('email')
          .eq('id', userId)
          .maybeSingle()
        email = authUser?.email ?? null
      } catch (e) {
        console.warn('auth.users lookup failed:', e instanceof Error ? e.message : e)
      }
    }

    if (!email) {
      return { statusCode: 200, headers, body: JSON.stringify({ skipped: true, reason: 'recipient has no email on file' }) }
    }

    const html = buildHtml({
      title,
      body: emailBody,
      rows,
      action: action ? { ...action, url: (action.url ?? '').replace(/\/$/, '') } : null,
    })

    console.log(`[send-email] sending "${subject}" to ${email} (display=${displayName})`)

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: SENDER,
        to: [profile.email],
        subject,
        html,
        tags: [{ name: 'type', value: type }],
      }),
    })

    const data = await res.json()
    if (!res.ok) {
      console.error('Resend error:', JSON.stringify(data))
      const detail = data?.message ?? data?.name ?? res.status
      return { statusCode: 502, headers, body: JSON.stringify({ error: `Email provider error: ${detail}` }) }
    }

    return { statusCode: 200, headers, body: JSON.stringify({ ok: true, id: data.id }) }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    console.error('send-email error:', msg)
    return { statusCode: 500, headers, body: JSON.stringify({ error: msg }) }
  }
}

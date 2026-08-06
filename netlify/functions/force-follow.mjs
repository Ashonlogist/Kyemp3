import { createClient } from '@supabase/supabase-js'
import { verifyToken, bearerToken } from './_lib/auth.mjs'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json',
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' }
  }
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) }
  }

  try {
    const result = await verifyToken(bearerToken(event))
    if (!result?.payload?.sub) {
      const reason = result?.error ?? 'Missing authorization header'
      return { statusCode: 401, headers, body: JSON.stringify({ error: `Unauthorized: ${reason}` }) }
    }

    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

    // Only platform admins may force-follow
    const { data: caller } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', result.payload.sub)
      .maybeSingle()
    if (caller?.role !== 'admin') {
      return { statusCode: 403, headers, body: JSON.stringify({ error: 'Admin only' }) }
    }

    const body = JSON.parse(event.body ?? '{}')
    const { targetId } = body
    if (!targetId) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'targetId is required' }) }
    }

    // Verify the target exists
    const { data: target } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', targetId)
      .maybeSingle()
    if (!target) {
      return { statusCode: 404, headers, body: JSON.stringify({ error: 'Target account not found' }) }
    }

    // All profiles except the target itself
    const { data: profiles, error: listErr } = await supabase
      .from('profiles')
      .select('id')
      .neq('id', targetId)
    if (listErr) throw listErr

    const rows = (profiles ?? []).map(p => ({ follower_id: p.id, following_id: targetId }))

    if (rows.length === 0) {
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, inserted: 0, skipped: 0, total: 0 }) }
    }

    const { error: insertErr } = await supabase
      .from('follows')
      .upsert(rows, { onConflict: 'follower_id,following_id', ignoreDuplicates: true })

    if (insertErr) throw insertErr

    const total = rows.length
    console.log(`[force-follow] ${total} users now follow ${targetId} (requested by admin ${result.payload.sub})`)

    return { statusCode: 200, headers, body: JSON.stringify({ ok: true, inserted: total, total }) }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    console.error('force-follow error:', msg)
    return { statusCode: 500, headers, body: JSON.stringify({ error: msg }) }
  }
}

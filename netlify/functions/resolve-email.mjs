import { createClient } from '@supabase/supabase-js'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json',
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' }
  }

  const url = new URL(event.rawUrl)
  const phone = url.searchParams.get('phone')

  if (!phone) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Missing phone parameter' }) }
  }

  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

  const { data, error } = await supabase
    .from('profiles')
    .select('email')
    .eq('phone', phone)
    .maybeSingle()

  if (error) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: 'Lookup failed' }) }
  }

  return { statusCode: 200, headers, body: JSON.stringify({ email: data?.email ?? null }) }
}

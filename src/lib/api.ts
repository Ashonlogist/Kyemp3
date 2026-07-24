import { supabase } from '@/lib/supabase'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string

async function authHeaders(): Promise<HeadersInit> {
  const { data: { session } } = await supabase.auth.getSession()
  return {
    Authorization: `Bearer ${session?.access_token ?? ANON_KEY}`,
    'Content-Type': 'application/json',
  }
}

export async function initiatePayment(params: {
  pool_id: string
  units: number
  channel: 'mobile_money' | 'card'
  phone?: string
}) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-initiate-payment`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Payment initiation failed')
  return data as {
    reference: string
    channel: string
    authorization_url: string | null
    access_code: string | null
    display_text: string | null
    status: string
    amount: number
  }
}

export async function checkPayment(reference: string) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-check-payment`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ reference }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Payment check failed')
  return data as {
    status: 'success' | 'pending' | 'failed'
    contribution_status?: string
    gateway_status?: string
    display_text?: string
    message?: string
  }
}

export async function processDeadlines() {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-process-deadlines`, {
    method: 'POST',
    headers: await authHeaders(),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Failed to process deadlines')
  return data
}

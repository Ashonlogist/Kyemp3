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
  save_card?: boolean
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

// ── Saved cards (3a) ──

export async function listSavedCards() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { data, error } = await supabase
    .from('saved_payment_methods')
    .select('*')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as Array<import('@/types').SavedPaymentMethod>
}

export async function chargeCard(params: {
  pool_id: string
  units: number
  payment_method_id: string
}) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-charge-card`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Card charge failed')
  return data as {
    status: 'success' | 'pending' | 'failed'
    reference?: string
    gateway_status?: string
    display_text?: string
    message?: string
  }
}

export async function removeCard(payment_method_id: string) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-card-remove`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ payment_method_id }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Could not remove card')
  return data as { ok: boolean; payment_method_id: string }
}

// ── Payout accounts (3b) ──

export async function payoutAccountAction(params: {
  action: 'list_banks' | 'resolve' | 'create' | 'remove'
  type?: 'bank' | 'mobile_money'
  recipient_type?: 'ghipss' | 'mobile_money'
  bank_code?: string
  account_number?: string
  name?: string
  account_id?: string
}) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-payout-account`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Payout account action failed')
  return data
}

export async function payoutTransferAction(params: {
  action: 'initiate' | 'finalize'
  pool_id?: string
  payout_account_id?: string
  reason?: string
  transfer_id?: string
  otp?: string
}) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-payout-transfer`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Payout transfer action failed')
  return data
}

export async function poolStatusAction(params: {
  action: 'approve' | 'close' | 'cancel' | 'mark_purchased' | 'mark_fulfilled' | 'fail'
  pool_id: string
  reason?: string
}) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-pool-status`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `Pool status action failed (${res.status})`)
  return data as { ok: boolean; pool_id: string; status: string }
}

export async function fulfillmentAction(params: {
  action: 'set_method' | 'ready_pickup' | 'out_for_delivery' | 'delivered' | 'verify_pickup'
  contribution_id?: string
  pool_id?: string
  method?: 'pickup' | 'delivery'
  delivery_fee_ghs?: number
  pickup_code?: string
  partner?: string
  tracking_ref?: string
}) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-fulfillment`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `Fulfillment action failed (${res.status})`)
  return data
}

export async function deleteUser(userId: string) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-admin-delete-user`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ user_id: userId }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `Delete user failed (${res.status})`)
  return data as { ok: boolean; user_id: string }
}

export async function processDeadlines() {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-process-deadlines`, {
    method: 'POST',
    headers: await authHeaders(),
  })
  let data: Record<string, unknown> = {}
  try {
    data = await res.json()
  } catch {
    data = {}
  }
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `Failed to process deadlines (${res.status})`)
  return data
}

export async function notifyPoolSubmitted(poolId: string) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-pool-create`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ pool_id: poolId }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `Pool submission alert failed (${res.status})`)
  return data as { ok: boolean; pool_id: string }
}

export async function flagDispute(poolId: string, reason: string) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-dispute-flag`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ pool_id: poolId, reason }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `Dispute flag failed (${res.status})`)
  return data as { ok: boolean; pool_id: string }
}

export async function uploadToStorage(folder: string, file: File): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const ext = file.name.split('.').pop() ?? 'jpg'
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const path = `${folder}/${name}`
  const { error } = await supabase.storage.from('uploads').upload(path, file, {
    cacheControl: '3600',
    upsert: false,
  })
  if (error) throw error
  return `${SUPABASE_URL}/storage/v1/object/public/uploads/${path}`
}

interface NotificationEmailPayload {
  userId: string
  type: string
  subject: string
  title: string
  body: string
  rows?: { label: string; value: string }[]
  action?: { label: string; url: string } | null
}

export async function sendNotificationEmail(payload: NotificationEmailPayload): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch('/.netlify/functions/send-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session?.access_token ?? ''}`,
      },
      body: JSON.stringify({ ...payload, action: payload.action ?? null }),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      console.warn(`Email send failed (${res.status}):`, text.slice(0, 500))
    }
  } catch (err) {
    console.warn('Email send failed (non-fatal):', err)
  }
}

export function siteUrl(path = '/'): string {
  return `${window.location.origin}${path}`
}

// ── Social / KYC API ──

export async function followUser(userId: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('follows').insert({
    follower_id: session.user.id,
    following_id: userId,
  })
  if (error) throw error
}

export async function unfollowUser(userId: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('follows')
    .delete()
    .eq('follower_id', session.user.id)
    .eq('following_id', userId)
  if (error) throw error
}

export async function likePool(poolId: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('likes').insert({
    user_id: session.user.id,
    pool_id: poolId,
  })
  if (error) throw error
}

export async function unlikePool(poolId: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('likes')
    .delete()
    .eq('user_id', session.user.id)
    .eq('pool_id', poolId)
  if (error) throw error
}

export async function sendDM(recipientId: string, content: string, poolId?: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('dms').insert({
    sender_id: session.user.id,
    recipient_id: recipientId,
    content,
    pool_id: poolId ?? null,
  })
  if (error) throw error
}

export async function submitVerification(idDocumentUrl: string, selfieUrl: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('verification_requests').insert({
    user_id: session.user.id,
    id_document_url: idDocumentUrl,
    selfie_url: selfieUrl,
    status: 'pending',
  })
  if (error) throw error
}

export async function getChatRoom(poolId: string) {
  const { data } = await supabase
    .from('chat_rooms')
    .select('*')
    .eq('pool_id', poolId)
    .maybeSingle()
  if (!data) {
    const { data: newRoom, error } = await supabase
      .from('chat_rooms')
      .insert({ pool_id: poolId })
      .select()
      .single()
    if (error) throw error
    return newRoom
  }
  return data
}

export async function sendMessage(chatRoomId: string, content: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('messages').insert({
    chat_room_id: chatRoomId,
    sender_id: session.user.id,
    content,
  })
  if (error) throw error
}

export async function getMessages(chatRoomId: string) {
  const { data } = await supabase
    .from('messages')
    .select('*, sender:profiles!sender_id(id, display_name, avatar_url)')
    .eq('chat_room_id', chatRoomId)
    .order('created_at', { ascending: true })
    .limit(200)
  return (data ?? []) as unknown as Array<{ id: string; chat_room_id: string; sender_id: string; content: string; created_at: string; sender: { id: string; display_name: string | null; avatar_url: string | null } }>
}

// ── Phone OTP ──

export async function sendPhoneOTP(phone: string) {
  const { data, error } = await supabase.auth.signInWithOtp({
    phone,
    options: {
      shouldCreateUser: true,
      channel: 'sms',
    },
  })
  if (error) throw error
  return data
}

export async function verifyPhoneOTP(phone: string, token: string) {
  const { data, error } = await supabase.auth.verifyOtp({
    phone,
    token,
    type: 'sms',
  })
  if (error) throw error
  return data
}

export async function signUpWithPhone(phone: string, password: string, display_name: string, email: string) {
  const { data, error } = await supabase.auth.signUp({
    phone,
    password,
    options: {
      data: {
        display_name,
        email,
      },
    },
  })
  if (error) throw error
  return data
}

export async function signInWithPhoneOTP(phone: string) {
  const { data, error } = await supabase.auth.signInWithOtp({
    phone,
  })
  if (error) throw error
  return data
}

export async function verifyPhoneOTPForLogin(phone: string, token: string) {
  const { data, error } = await supabase.auth.verifyOtp({
    phone,
    token,
    type: 'sms',
  })
  if (error) throw error
  return data
}

// ── Markets ──

export interface MarketCartItem {
  market_product_id: string
  quantity: number
}

export async function marketCheckout(params: {
  market_id: string
  items: MarketCartItem[]
  channel: 'mobile_money' | 'card' | 'saved_card'
  phone?: string
  save_card?: boolean
  payment_method_id?: string
}) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-market-checkout`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Market checkout failed')
  return data as {
    reference?: string
    channel: string
    authorization_url?: string | null
    access_code?: string | null
    display_text?: string | null
    status?: string
    gateway_status?: string | null
    amount?: number
  }
}

export async function marketCheckPayment(reference: string) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-market-check-payment`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ reference }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Order check failed')
  return data as {
    status: 'success' | 'pending' | 'failed'
    order_status?: string
    gateway_status?: string
    display_text?: string
    message?: string
  }
}

export async function marketOrderAction(params: {
  selection_id: string
  action: 'edit' | 'cancel'
  quantity?: number
}) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-market-order`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(params),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Order action failed')
  return data as { ok: boolean; selection_id: string; refund_initiated?: boolean; amount?: number }
}

export async function marketCloseAction(market_id: string) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-market-close`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ market_id }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Could not close market')
  return data as { ok: boolean; market_id: string }
}

export async function marketDeadlines() {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/kyemp3-market-deadlines`, {
    method: 'POST',
    headers: await authHeaders(),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Failed to process market deadlines')
  return data as { processed: number; closed: Array<{ market_id: string; title: string }> }
}

// ── Groups ──

export async function sendGroupMessage(params: {
  group_id: string
  content: string
  message_type?: 'text' | 'pool_share' | 'market_share'
  reference_id?: string | null
}) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('group_messages').insert({
    group_id: params.group_id,
    sender_id: session.user.id,
    content: params.content,
    message_type: params.message_type ?? 'text',
    reference_id: params.reference_id ?? null,
  })
  if (error) throw error
}

export async function addGroupMember(groupId: string, userId: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('group_members').insert({
    group_id: groupId,
    user_id: userId,
    role: 'member',
  })
  if (error) throw error
}

export async function removeGroupMember(groupId: string, userId: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase
    .from('group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId)
  if (error) throw error
}

// ── Sharing ──

export async function recordShareEvent(params: {
  pool_id?: string | null
  market_id?: string | null
  destination_type: import('@/types').ShareDestination
  destination_id?: string | null
  platform?: string | null
}) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await supabase.from('share_events').insert({
    pool_id: params.pool_id ?? null,
    market_id: params.market_id ?? null,
    shared_by_user_id: session.user.id,
    destination_type: params.destination_type,
    destination_id: params.destination_id ?? null,
    platform: params.platform ?? null,
  })
  if (error) throw error
}

import { api, auth, db, reach } from '@/lib/db'
import type { Detail } from '../../shared/details'
import type { Currency } from '../../shared/landed'
import type { Pick } from '../../shared/options'
import type { Audience, SendKind } from '../../shared/sms'
import type { Stage } from '../../shared/tracking'

export async function initiatePayment(params: {
  pool_id: string
  units: number
  picks?: Pick[]
  channel: 'mobile_money' | 'card'
  phone?: string
  save_card?: boolean
}) {
  return api<{
    reference: string
    channel: string
    authorization_url: string | null
    access_code: string | null
    display_text: string | null
    status: string
    amount: number
  }>('fn/initiate-payment', params)
}

export async function checkPayment(reference: string) {
  return api<{
    status: 'success' | 'pending' | 'failed'
    contribution_status?: string
    gateway_status?: string
    display_text?: string
    message?: string
  }>('fn/check-payment', { reference })
}

// ── Saved cards (3a) ──

export async function listSavedCards() {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { data, error } = await db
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
  picks?: Pick[]
  payment_method_id: string
}) {
  return api<{
    status: 'success' | 'pending' | 'failed'
    reference?: string
    gateway_status?: string
    display_text?: string
    message?: string
  }>('fn/charge-card', params)
}

export async function removeCard(payment_method_id: string) {
  return api<{ ok: boolean; payment_method_id: string }>('fn/card-remove', { payment_method_id })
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
  return api<any>('fn/payout-account', params)
}

export async function payoutTransferAction(params: {
  action: 'initiate' | 'finalize'
  pool_id?: string
  payout_account_id?: string
  reason?: string
  transfer_id?: string
  otp?: string
}) {
  return api<any>('fn/payout-transfer', params)
}

export async function poolStatusAction(params: {
  action: 'approve' | 'close' | 'cancel' | 'mark_purchased' | 'mark_fulfilled' | 'fail'
  pool_id: string
  reason?: string
}) {
  return api<{ ok: boolean; pool_id: string; status: string; refunds?: { started: number; failed: number } }>('fn/pool-status', params)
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
  return api<any>('fn/fulfillment', params)
}

export async function deleteUser(userId: string) {
  return api<{ ok: boolean; user_id: string }>('fn/admin-delete-user', { user_id: userId })
}

// ── Texts from admins ──

export interface SmsReach {
  people: number
  left_out: { no_number: number; unconfirmed: number; confirmed: number; opted_out: number; reminded: number }
  credits: number
  balance: number | null
}
export interface SmsSend {
  id: string
  kind: SendKind
  audience: Audience
  text: string
  pool_title: string | null
  sent_by_name: string | null
  created_at: string
  people: number
  waiting: number
  sent: number
  /** No answer in time, but it probably went. */
  unsure: number
  failed: number
  skipped: number
}
export interface SmsHistory { sends: SmsSend[]; failed: { send_id: string; name: string | null; error: string }[] }

export const textMembers = <T = unknown>(action: 'preview' | 'start' | 'continue' | 'history', body: Record<string, unknown> = {}) =>
  api<T>('fn/text-members', { ...body, action })

export async function reviewId(request_id: string, approve: boolean, reason?: string) {
  return api<{ ok: boolean; status: string }>('fn/review-id', { request_id, approve, reason })
}

export async function processDeadlines() {
  return api<{ processed: number; refunds_retried?: number }>('fn/process-deadlines', {})
}

export async function notifyPoolSubmitted(poolId: string) {
  return api<{ ok: boolean; pool_id: string }>('fn/pool-create', { pool_id: poolId })
}

export async function flagDispute(poolId: string, reason: string) {
  return api<{ ok: boolean; pool_id: string }>('fn/dispute-flag', { pool_id: poolId, reason })
}

export async function uploadToStorage(file: File): Promise<string> {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  return upload('public', file)
}

/** Identity documents. Only their owner and admins can open these. */
export const uploadPrivate = (file: File) => upload('kyc', file)

async function upload(folder: 'public' | 'kyc', file: File): Promise<string> {
  const res = await reach(`/api/files/${folder}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error ?? 'Upload failed')
  return data.url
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
    await api('fn/send-email', { ...payload, action: payload.action ?? null })
  } catch (err) {
    console.warn('Email send failed (non-fatal):', err)
  }
}

export function siteUrl(path = '/'): string {
  return `${window.location.origin}${path}`
}

// ── Social / KYC API ──

export async function followUser(userId: string) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('follows').insert({
    follower_id: session.user.id,
    following_id: userId,
  })
  if (error) throw error
}

export async function unfollowUser(userId: string) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('follows')
    .delete()
    .eq('follower_id', session.user.id)
    .eq('following_id', userId)
  if (error) throw error
}

export async function likePool(poolId: string) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('likes').insert({
    user_id: session.user.id,
    pool_id: poolId,
  })
  if (error) throw error
}

export async function unlikePool(poolId: string) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('likes')
    .delete()
    .eq('user_id', session.user.id)
    .eq('pool_id', poolId)
  if (error) throw error
}

export async function sendDM(recipientId: string, content: string, poolId?: string) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('dms').insert({
    sender_id: session.user.id,
    recipient_id: recipientId,
    content,
    pool_id: poolId ?? null,
  })
  if (error) throw error
}

export async function submitVerification(idDocumentUrl: string, selfieUrl: string) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('verification_requests').insert({
    user_id: session.user.id,
    id_document_url: idDocumentUrl,
    selfie_url: selfieUrl,
    status: 'pending',
  })
  if (error) throw error
}

export async function getChatRoom(poolId: string) {
  const { data } = await db
    .from('chat_rooms')
    .select('*')
    .eq('pool_id', poolId)
    .maybeSingle()
  if (!data) {
    const { data: newRoom, error } = await db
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
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('messages').insert({
    chat_room_id: chatRoomId,
    sender_id: session.user.id,
    content,
  })
  if (error) throw error
}

export async function getMessages(chatRoomId: string) {
  const { data } = await db
    .from('messages')
    .select('*, sender:profiles!sender_id(id, display_name, avatar_url)')
    .eq('chat_room_id', chatRoomId)
    .order('created_at', { ascending: true })
    .limit(200)
  return (data ?? []) as unknown as Array<{ id: string; chat_room_id: string; sender_id: string; content: string; created_at: string; sender: { id: string; display_name: string | null; avatar_url: string | null } }>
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
  return api<{
    reference?: string
    channel: string
    authorization_url?: string | null
    access_code?: string | null
    display_text?: string | null
    status?: string
    gateway_status?: string | null
    amount?: number
  }>('fn/market-checkout', params)
}

export async function marketCheckPayment(reference: string) {
  return api<{
    status: 'success' | 'pending' | 'failed'
    order_status?: string
    gateway_status?: string
    display_text?: string
    message?: string
  }>('fn/market-check-payment', { reference })
}

export async function marketOrderAction(params: {
  selection_id: string
  action: 'edit' | 'cancel'
  quantity?: number
}) {
  return api<{ ok: boolean; selection_id: string; refund_initiated?: boolean; amount?: number }>('fn/market-order', params)
}

export async function marketCloseAction(market_id: string) {
  return api<{ ok: boolean; market_id: string }>('fn/market-close', { market_id })
}

export async function marketDeadlines() {
  return api<{ processed: number; closed: Array<{ market_id: string; title: string }> }>('fn/market-deadlines', {})
}

// ── Groups ──

export async function sendGroupMessage(params: {
  group_id: string
  content: string
  message_type?: 'text' | 'pool_share' | 'market_share'
  reference_id?: string | null
}) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('group_messages').insert({
    group_id: params.group_id,
    sender_id: session.user.id,
    content: params.content,
    message_type: params.message_type ?? 'text',
    reference_id: params.reference_id ?? null,
  })
  if (error) throw error
}

export async function addGroupMember(groupId: string, userId: string) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('group_members').insert({
    group_id: groupId,
    user_id: userId,
    role: 'member',
  })
  if (error) throw error
}

export async function removeGroupMember(groupId: string, userId: string) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db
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
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Not authenticated')
  const { error } = await db.from('share_events').insert({
    pool_id: params.pool_id ?? null,
    market_id: params.market_id ?? null,
    shared_by_user_id: session.user.id,
    destination_type: params.destination_type,
    destination_id: params.destination_id ?? null,
    platform: params.platform ?? null,
  })
  if (error) throw error
}

/** What we could read from a product link. `blocked` when the shop wouldn't let us. */
export interface LinkedProduct {
  link: string
  title: string
  image: string | null
  price: number | null
  currency: Currency | null
  tiers: { from: number; price: number }[]
  min_order: number | null
  details: Detail[]
  images: string[]
  blocked: boolean
}
export const readLink = (link: string) => api<LinkedProduct>('fn/read-link', { link })

export const requestProduct = (request: { link: string; title: string; note: string; image_url: string | null }) =>
  api<{ id: string; pool_id: string | null; already: boolean }>('fn/request-product', request)

export const trackPool = (update: { pool_id: string; stage: Stage; note: string; expected_at: string | null }) =>
  api<{ ok: boolean }>('fn/pool-tracking', update)

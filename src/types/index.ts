import type { Costs } from '../../shared/landed'
import type { Option, Pick } from '../../shared/options'
import type { Stage } from '../../shared/tracking'

export type PoolType = 'product' | 'service' | 'investment'

export type PoolStatus =
  | 'pending_approval'
  | 'open'
  | 'confirmed_purchasing'
  | 'purchased'
  | 'fulfilled'
  | 'failed_refunded'
  | 'cancelled'

export type ContributionStatus = 'pending' | 'confirmed' | 'refunded' | 'failed'

export type VerificationLevel = 'none' | 'blue' | 'green' | 'gray'

export interface Profile {
  id: string
  phone: string
  display_name: string | null
  email: string | null
  role: 'member' | 'staff' | 'admin'
  trust_score: number
  avatar_url: string | null
  created_at: string
  is_verified: boolean
  verification_level: VerificationLevel
  kyc_status: 'none' | 'pending' | 'verified' | 'rejected'
  kyc_data: Record<string, unknown> | null
  bio: string | null
  location: string | null
  website: string | null
  social_handle: string | null
  followers_count: number
  following_count: number
  phone_verified: boolean
  email_verified: boolean
  otp_secret: string | null
}

export interface Follow {
  id: string
  follower_id: string
  following_id: string
  created_at: string
}

export interface Like {
  id: string
  user_id: string
  pool_id: string
  created_at: string
}

export interface ChatRoom {
  id: string
  pool_id: string | null
  created_at: string
  pool?: Pool
}

export interface Message {
  id: string
  chat_room_id: string
  sender_id: string
  content: string
  created_at: string
  sender?: Profile
}

export interface DM {
  id: string
  sender_id: string
  recipient_id: string
  pool_id: string | null
  content: string
  read: boolean
  created_at: string
  sender?: Profile
  recipient?: Profile
  pool?: Pool
}

export interface VerificationRequest {
  id: string
  user_id: string
  id_document_url: string | null
  selfie_url: string | null
  status: 'pending' | 'approved' | 'rejected'
  admin_notes: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  user?: Profile
}

export type MarketStatus = 'draft' | 'open' | 'closed' | 'fulfilled' | 'cancelled'
export type MarketSelectionStatus = 'pending' | 'confirmed' | 'paid' | 'refunded' | 'cancelled'
export type AllocationStatus = 'pending' | 'handed_over' | 'shipped' | 'paid'
export type GroupRole = 'owner' | 'admin' | 'member'
export type ShareDestination = 'dm' | 'group' | 'external_social'

/** Where an order is on its way to Ghana. */
export interface PoolTrackingStep {
  pool_id: string
  stage: Stage
  note: string
  expected_at: string | null
  created_at: string
}

export interface ProductRequest {
  id: string
  user_id: string
  title: string
  note: string
  link: string
  image_url: string | null
  pool_id: string | null
  created_at: string
}

export interface Pool {
  id: string
  organizer_id: string
  pool_type: PoolType
  title: string
  description: string
  image_url: string | null
  status: PoolStatus
  deadline: string
  visibility: 'private' | 'public'
  group_id: string | null
  group?: Group
  created_at: string
  // product fields
  supplier_link: string | null
  unit_bulk_price: number | null
  moq_units: number | null
  price_per_participant: number | null
  options?: Option[] | null
  /** Only filled in for the organizer and staff. */
  costs?: Costs | null
  request_id?: string | null
  // service fields
  provider_name: string | null
  normal_price: number | null
  discounted_price: number | null
  required_participants: number | null
  // investment fields
  instrument_name: string | null
  price_per_unit: number | null
  min_units_required: number | null
  total_amount_needed: number | null
  // computed/joined
  organizer?: Profile
  contribution_count?: number
  total_raised?: number
  participant_count?: number
}

export interface PoolContribution {
  id: string
  pool_id: string
  user_id: string
  amount: number
  /** Transaction fee paid on top of `amount`. */
  fee_ghs?: number
  /** Paystack's charge, also on top. Not returned by refunds. */
  processing_fee_ghs?: number
  units: number
  picks?: Pick[] | null
  status: ContributionStatus
  paystack_reference: string | null
  fulfillment_status: 'pending' | 'ready_pickup' | 'out_for_delivery' | 'delivered' | null
  fulfillment_method: 'pickup' | 'delivery' | null
  pickup_code: string | null
  pickup_verified_at: string | null
  delivery_partner: string | null
  delivery_tracking_ref: string | null
  delivery_fee_ghs: number | null
  delivered_at: string | null
  created_at: string
  updated_at: string
  pool?: Pool
  user?: Profile
}

export interface Payment {
  id: string
  contribution_id: string
  user_id: string
  pool_id: string
  amount: number
  paystack_reference: string
  paystack_status: string
  channel: string | null
  metadata: Record<string, unknown>
  created_at: string
}

export interface RefundEvent {
  id: string
  contribution_id: string
  pool_id: string
  user_id: string
  amount: number
  paystack_refund_id: string | null
  status: 'pending' | 'processed' | 'failed'
  reason: string
  created_at: string
}

export interface Notification {
  id: string
  user_id: string
  title: string
  body: string
  type: string
  read: boolean
  pool_id: string | null
  created_at: string
}

export interface Post {
  id: string
  user_id: string
  content: string | null
  image_url: string | null
  poll_question: string | null
  poll_options: string[]
  created_at: string
  updated_at: string
  user?: Profile
}

export interface PollVote {
  id: string
  post_id: string
  user_id: string
  option_index: number
  created_at: string
}

export interface Comment {
  id: string
  post_id: string | null
  pool_id: string | null
  parent_id: string | null
  user_id: string
  content: string
  created_at: string
  user?: Profile
}

export interface OrganizerReview {
  id: string
  organizer_id: string
  reviewer_id: string
  pool_id: string
  rating: number
  comment: string | null
  created_at: string
  reviewer?: Profile
}

export interface DisputeFlag {
  id: string
  pool_id: string
  flagger_id: string
  reason: string
  status: 'open' | 'resolved' | 'dismissed'
  admin_notes: string | null
  created_at: string
  pool?: Pool
  flagger?: Profile
}

export interface SavedPaymentMethod {
  id: string
  user_id: string
  paystack_authorization_code: string
  last4: string
  card_type: string | null
  brand: string | null
  bank: string | null
  exp_month: string | null
  exp_year: string | null
  created_at: string
}

export interface PayoutAccount {
  id: string
  organizer_id: string
  recipient_code: string
  recipient_type: 'ghipss' | 'mobile_money'
  bank_code: string
  bank_name: string | null
  account_name: string | null
  account_number_masked: string
  currency: string
  created_at: string
}

export interface DeletedAccount {
  user_id: string
  name: string | null
  email_hint: string | null
  /** Null when it was removed straight from the database. */
  deleted_by_name: string | null
  created_at: string
}

export interface PayoutTransfer {
  id: string
  pool_id: string
  amount_ghs: number
  transfer_fee_ghs?: number
  recipient_id: string
  payout_account_id: string | null
  recipient_code: string
  triggered_by: string
  transfer_code: string | null
  paystack_reference: string
  status: 'pending' | 'success' | 'failed' | 'otp'
  reason: string
  created_at: string
  updated_at: string
  pool?: Pool
  payout_account?: PayoutAccount
  triggerer?: Profile
}

export interface PoolStats {
  pool_id: string
  contribution_count: number
  participant_count: number
  total_raised: number
}

// ── Markets ──

export interface MarketProduct {
  id: string
  market_id: string
  name: string
  image_url: string | null
  unit_price: number
  supplier: string
  source_url: string | null
  max_quantity: number | null
  min_quantity: number | null
  created_at: string
}

export interface Market {
  id: string
  creator_id: string
  title: string
  description: string
  cover_image_url: string | null
  status: MarketStatus
  visibility: 'private' | 'public'
  group_id: string | null
  close_at: string | null
  shipping_fee_ghs: number
  created_at: string
  updated_at: string
  creator?: Profile
  group?: Group
  products?: MarketProduct[]
  // joined stats (market_stats view)
  buyer_count?: number
  selection_count?: number
  total_raised?: number
}

export interface MarketSelection {
  id: string
  market_id: string
  market_product_id: string
  buyer_id: string
  quantity: number
  amount: number
  /** Transaction fee paid on top of `amount`. */
  fee_ghs?: number
  /** Paystack's charge, also on top. Not returned by refunds. */
  processing_fee_ghs?: number
  status: MarketSelectionStatus
  paystack_reference: string | null
  created_at: string
  updated_at: string
  product?: MarketProduct
  buyer?: Profile
  allocation?: MarketAllocation
}

export interface MarketPayment {
  id: string
  market_id: string
  user_id: string
  amount: number
  paystack_reference: string
  paystack_status: string
  channel: string | null
  metadata: Record<string, unknown>
  created_at: string
}

export interface MarketAllocation {
  id: string
  market_selection_id: string
  status: AllocationStatus
  shipping_allocated: number
  updated_at: string
}

export interface MarketRefundEvent {
  id: string
  market_selection_id: string
  market_id: string
  user_id: string
  amount: number
  paystack_refund_id: string | null
  status: 'pending' | 'processed' | 'failed'
  reason: string
  created_at: string
}

// ── Groups ──

export interface Group {
  id: string
  name: string
  description: string
  cover_image_url: string | null
  creator_id: string
  created_at: string
  creator?: Profile
  members?: GroupMember[]
}

export interface GroupMember {
  id: string
  group_id: string
  user_id: string
  role: GroupRole
  joined_at: string
  user?: Profile
}

export interface GroupMessage {
  id: string
  group_id: string
  sender_id: string
  content: string
  message_type: 'text' | 'pool_share' | 'market_share'
  reference_id: string | null
  created_at: string
  sender?: Profile
  pool?: Pool
  market?: Market
}

// ── Sharing (audit trail) ──

export interface ShareEvent {
  id: string
  pool_id: string | null
  market_id: string | null
  shared_by_user_id: string
  destination_type: ShareDestination
  destination_id: string | null
  platform: string | null
  created_at: string
  sharer?: Profile
  pool?: Pool
  market?: Market
}

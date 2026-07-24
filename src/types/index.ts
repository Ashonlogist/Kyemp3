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

export interface Profile {
  id: string
  phone: string
  display_name: string | null
  email: string | null
  role: 'member' | 'admin'
  trust_score: number
  avatar_url: string | null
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
  created_at: string
  // product fields
  supplier_link: string | null
  unit_bulk_price: number | null
  moq_units: number | null
  price_per_participant: number | null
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
  units: number
  status: ContributionStatus
  paystack_reference: string | null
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
}

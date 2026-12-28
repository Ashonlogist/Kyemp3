// What's in the database, and who may see or change it.
//
// D1 has no row-level security, so this file is the only thing between a
// signed-in person and everyone else's data. Anything not listed is refused.
// Money tables have no write rules at all: only worker/functions touch them.

import { landed, tidyCosts } from '../shared/landed.ts'
import { tidyOptions } from '../shared/options.ts'
import { tidyDetails, tidyImages } from '../shared/details.ts'
import { ghanaPhone } from '../shared/phone.ts'
import { DbError } from '../shared/query.ts'

export type ColumnType = 'text' | 'time' | 'bool' | 'json' | 'int' | 'num'

/** Who is asking. `null` when they aren't signed in. */
export interface Viewer { id: string; role: 'member' | 'staff' | 'admin' }
type Me = Viewer | null

const COLUMNS = {
  profiles: 'id phone display_name email role trust_score:num avatar_url created_at:time updated_at:time is_verified:bool kyc_status kyc_data:json bio location website social_handle followers_count:int following_count:int phone_verified:bool email_verified:bool verification_level',
  groups: 'id name description cover_image_url creator_id created_at:time',
  pools: 'id organizer_id pool_type title description image_url status deadline:time supplier_link unit_bulk_price:num moq_units:int price_per_participant:num created_at:time updated_at:time confirmed_at:time purchased_at:time fulfilled_at:time visibility group_id options:json costs:json request_id details:json images:json',
  chat_rooms: 'id pool_id created_at:time',
  posts: 'id user_id content image_url poll_question poll_options:json created_at:time updated_at:time',
  comments: 'id post_id pool_id parent_id user_id content created_at:time',
  dispute_flags: 'id pool_id flagger_id reason status admin_notes created_at:time',
  dms: 'id sender_id recipient_id pool_id content read:bool created_at:time',
  follows: 'id follower_id following_id created_at:time',
  group_members: 'id group_id user_id role joined_at:time',
  group_messages: 'id group_id sender_id content message_type reference_id created_at:time',
  likes: 'id user_id pool_id created_at:time',
  markets: 'id creator_id title description cover_image_url status visibility group_id close_at:time shipping_fee_ghs:num created_at:time updated_at:time',
  market_products: 'id market_id name image_url unit_price:num supplier source_url max_quantity:int min_quantity:int created_at:time',
  market_selections: 'id market_id market_product_id buyer_id quantity:int amount:num status paystack_reference created_at:time updated_at:time fee_ghs:num processing_fee_ghs:num',
  market_allocations: 'id market_selection_id status shipping_allocated:num updated_at:time',
  market_payments: 'id market_id user_id amount:num paystack_reference paystack_status channel metadata:json created_at:time',
  market_refund_events: 'id market_selection_id market_id user_id amount:num paystack_refund_id status reason created_at:time',
  messages: 'id chat_room_id sender_id content created_at:time',
  notification_preferences: 'user_id category channel enabled:bool updated_at:time',
  notifications: 'id user_id title body type read:bool pool_id created_at:time',
  organizer_reviews: 'id organizer_id reviewer_id pool_id rating:int comment created_at:time',
  pool_contributions: 'id pool_id user_id amount:num units:int status paystack_reference created_at:time updated_at:time fulfillment_status paystack_access_code fulfillment_method pickup_code pickup_verified_at:time delivery_partner delivery_tracking_ref delivery_fee_ghs:num delivered_at:time fee_ghs:num processing_fee_ghs:num picks:json',
  payments: 'id contribution_id user_id pool_id amount:num paystack_reference paystack_status channel metadata:json created_at:time',
  payout_accounts: 'id organizer_id recipient_code recipient_type bank_code bank_name account_name account_number_masked currency created_at:time',
  payout_transfers: 'id pool_id amount_ghs:num recipient_id payout_account_id recipient_code triggered_by transfer_code paystack_reference status reason created_at:time updated_at:time transfer_fee_ghs:num',
  poll_votes: 'id post_id user_id option_index:int created_at:time',
  pool_status_history: 'id pool_id from_status to_status actor_id reason created_at:time',
  push_subscriptions: 'id user_id endpoint keys_auth keys_p256dh user_agent created_at:time',
  refund_events: 'id contribution_id pool_id user_id amount:num paystack_refund_id status reason created_at:time',
  saved_payment_methods: 'id user_id paystack_authorization_code last4 card_type brand bank exp_month exp_year created_at:time',
  share_events: 'id pool_id market_id shared_by_user_id destination_type destination_id platform created_at:time',
  verification_requests: 'id user_id id_document_url selfie_url status admin_notes reviewed_by reviewed_at:time created_at:time',
  pool_tracking: 'pool_id stage note expected_at:time created_at:time updated_at:time',
  product_requests: 'id user_id title note link image_url pool_id created_at:time',
  product_request_votes: 'request_id user_id created_at:time',
  request_stats: 'request_id vote_count:int',
  pool_stats: 'pool_id participant_count:int contribution_count:int total_raised:num',
  market_stats: 'market_id buyer_count:int selection_count:int total_raised:num',
  deleted_accounts: 'user_id name email_hint deleted_by deleted_by_name created_at:time',
  sms_opt_outs: 'user_id created_at:time',
  sms_messages: 'id user_id type pool_id contribution_id status error created_at:time',
  stray_payments: 'paystack_reference user_id amount:num refund_ghs:num paystack_refund_id status created_at:time',
}
export type TableName = keyof typeof COLUMNS

export const TABLES = Object.fromEntries(Object.entries(COLUMNS).map(([table, list]) => [
  table,
  Object.fromEntries(list.split(' ').map(c => { const [name, type = 'text'] = c.split(':'); return [name, type] })),
])) as Record<TableName, Record<string, ColumnType>>

/** Rows that can be fetched along with another: column → table it points at. */
export const LINKS: Partial<Record<TableName, Record<string, TableName>>> = {
  chat_rooms: { pool_id: 'pools' },
  comments: { user_id: 'profiles', post_id: 'posts', pool_id: 'pools' },
  dispute_flags: { pool_id: 'pools', flagger_id: 'profiles' },
  dms: { sender_id: 'profiles', recipient_id: 'profiles', pool_id: 'pools' },
  follows: { follower_id: 'profiles', following_id: 'profiles' },
  group_members: { group_id: 'groups', user_id: 'profiles' },
  // A shared pool or market. Whichever one the id isn't comes back empty.
  group_messages: { sender_id: 'profiles', group_id: 'groups', 'reference_id>pools': 'pools', 'reference_id>markets': 'markets' },
  groups: { creator_id: 'profiles' },
  market_products: { market_id: 'markets' },
  market_selections: { market_id: 'markets', market_product_id: 'market_products', buyer_id: 'profiles' },
  markets: { creator_id: 'profiles', group_id: 'groups' },
  messages: { sender_id: 'profiles' },
  organizer_reviews: { organizer_id: 'profiles', reviewer_id: 'profiles', pool_id: 'pools' },
  payout_transfers: { pool_id: 'pools', recipient_id: 'profiles', payout_account_id: 'payout_accounts', triggered_by: 'profiles' },
  pool_contributions: { pool_id: 'pools', user_id: 'profiles' },
  pools: { organizer_id: 'profiles', group_id: 'groups' },
  posts: { user_id: 'profiles' },
  product_requests: { user_id: 'profiles', pool_id: 'pools' },
  share_events: { pool_id: 'pools', market_id: 'markets', shared_by_user_id: 'profiles', destination_id: 'groups' },
  verification_requests: { user_id: 'profiles', reviewed_by: 'profiles' },
}

/**
 * Columns hidden from the data API. `$me` columns are shown to the person the
 * row is about and to staff; `never` columns to nobody.
 */
export const PRIVATE: Partial<Record<TableName, { columns: string[]; unless: string | 'never' }>> = {
  profiles: { columns: ['phone', 'email', 'kyc_data'], unless: 'id' },
  // What the supplier charges and the margin on top.
  pools: { columns: ['costs'], unless: 'organizer_id' },
  saved_payment_methods: { columns: ['paystack_authorization_code'], unless: 'never' },
}

// ── Rules ──
// A rule is SQL that must hold for the row, with $me standing for the viewer's
// id. `true` allows every row and `false` none.

type Rule = (me: Me) => string | boolean
type Row = Record<string, unknown>

const isStaff = (me: Me) => me?.role === 'admin' || me?.role === 'staff'
const isAdmin = (me: Me) => me?.role === 'admin'
const everyone: Rule = () => true
const signedIn: Rule = me => !!me
const staff: Rule = isStaff
const admin: Rule = isAdmin
const own = (column: string): Rule => me => !!me && `${column} = $me`
const either = (...rules: Rule[]): Rule => me => {
  const all = rules.map(r => r(me))
  if (all.includes(true)) return true
  const parts = all.filter((r): r is string => typeof r === 'string')
  return parts.length > 0 && `(${parts.join(' OR ')})`
}

const MY_GROUPS = 'SELECT group_id FROM group_members WHERE user_id = $me'
const MY_ADMIN_GROUPS = `${MY_GROUPS} AND role IN ('owner', 'admin')`
/** Selling needs an ID check. The pages say so too, but this is what stops it. */
const VERIFIED = "EXISTS (SELECT 1 FROM profiles WHERE id = $me AND (role = 'admin' OR kyc_status = 'verified'))"
const inMyGroups: Rule = me => !!me && `group_id IN (${MY_GROUPS})`
const publicOnes: Rule = () => `visibility = 'public'`

// Only product pools are on offer. Ones of an older kind stay in the database,
// for their organizer, the people who paid into them, and staff.
const shopping = (rule: Rule): Rule => me => {
  const r = rule(me)
  return typeof r === 'string' ? `(${r}) AND pool_type = 'product'` : r && `pool_type = 'product'`
}
const canSeePool = either(shopping(publicOnes), own('organizer_id'), staff, shopping(inMyGroups),
  me => !!me && 'id IN (SELECT pool_id FROM pool_contributions WHERE user_id = $me)')
const canSeeMarket = either(publicOnes, own('creator_id'), staff, inMyGroups,
  me => !!me && 'id IN (SELECT market_id FROM market_selections WHERE buyer_id = $me)')
/** Follows from being able to see the row that `column` points at. */
const through = (column: string, table: string, rule: Rule): Rule => me => {
  const r = rule(me)
  return typeof r === 'string' ? `${column} IN (SELECT id FROM ${table} WHERE ${r})` : r
}
const myMarkets = (column: string): Rule => me => !!me && `${column} IN (SELECT id FROM markets WHERE creator_id = $me)`
const NO_MONEY = `id NOT IN (SELECT pool_id FROM pool_contributions WHERE status IN ('pending', 'confirmed'))`

interface Access {
  read: Rule
  /** Tidies or rejects what was typed before it's saved. */
  clean?: (row: Row) => void
  /** The same for new rows. */
  cleanNew?: (row: Row) => void
  insert?: {
    allow?: Rule
    /** Columns the website may fill in. */
    columns: string
    /** Columns the server decides, whatever was sent. */
    set?: (me: Viewer) => Row
    /** SQL that must be true for each new row, with $column for its values. */
    check?: (me: Viewer, row: Row) => string | null
    /** For adding or replacing: the columns that identify an existing row. */
    upsertOn?: string
  }
  update?: { allow: Rule; columns: string }[]
  delete?: Rule
}

export const ACCESS: Record<TableName, Access> = {
  profiles: {
    read: signedIn,
    // Sign-in looks people up by phone, so it's always stored one way.
    clean: row => {
      if (row.phone == null) return
      row.phone = ghanaPhone(String(row.phone))
      if (!row.phone) throw new DbError('Enter a valid Ghanaian phone number')
    },
    // Role, badge and trust score aren't here on purpose.
    update: [
      { allow: own('id'), columns: 'display_name phone avatar_url bio location website social_handle' },
      { allow: admin, columns: 'trust_score' },
    ],
  },
  pools: {
    read: canSeePool,
    cleanNew: row => {
      if (row.pool_type !== 'product') throw new DbError('Pools are for products only')
      if (row.supplier_link && !/^https?:\/\//i.test(String(row.supplier_link))) throw new DbError('The supplier link should start with https://')
      row.options = tidyOptions(row.options)
      row.details = tidyDetails(row.details)
      row.images = tidyImages(row.images)
      if (row.costs == null) return
      // The price comes from the costs, not from whatever was sent beside them.
      const costs = tidyCosts(row.costs)
      row.costs = costs
      row.moq_units = costs.units
      row.unit_bulk_price = row.price_per_participant = landed(costs).each
    },
    insert: {
      columns: 'pool_type title description image_url deadline supplier_link unit_bulk_price moq_units price_per_participant visibility group_id options costs request_id details images',
      set: me => ({ organizer_id: me.id, status: 'pending_approval' }),
      check: (_, row) => [
        VERIFIED,
        row.group_id && `$group_id IN (${MY_GROUPS})`,
        row.request_id && '$request_id IN (SELECT id FROM product_requests)',
      ].filter(Boolean).join(' AND '),
    },
    // Changing a pool goes through kyemp3-pool-status, never straight to the row.
    delete: me => isAdmin(me) ? NO_MONEY : !!me && `organizer_id = $me AND ${NO_MONEY}`,
  },
  pool_stats: { read: everyone },
  pool_tracking: { read: through('pool_id', 'pools', canSeePool) },
  product_requests: {
    read: everyone,
    // Your own until somebody else wants it too.
    delete: me => isAdmin(me) || (!!me && 'user_id = $me AND id NOT IN (SELECT request_id FROM product_request_votes WHERE user_id <> $me)'),
  },
  request_stats: { read: everyone },
  product_request_votes: {
    read: own('user_id'),
    insert: {
      columns: 'request_id',
      set: me => ({ user_id: me.id }),
      check: () => '$request_id IN (SELECT id FROM product_requests WHERE pool_id IS NULL)',
    },
    delete: own('user_id'),
  },
  pool_status_history: { read: staff },
  pool_contributions: { read: either(own('user_id'), staff) },
  payments: { read: own('user_id') },
  refund_events: { read: own('user_id') },
  deleted_accounts: { read: admin },
  stray_payments: { read: either(own('user_id'), admin) },
  saved_payment_methods: { read: own('user_id') },
  payout_accounts: { read: either(own('organizer_id'), admin) },
  payout_transfers: { read: either(own('recipient_id'), admin) },

  markets: {
    read: canSeeMarket,
    insert: {
      columns: 'title description cover_image_url status visibility group_id close_at shipping_fee_ghs',
      set: me => ({ creator_id: me.id }),
      check: (_, row) => `${VERIFIED} AND $status IN ('draft', 'open')` + (row.group_id ? ` AND $group_id IN (${MY_GROUPS})` : ''),
    },
  },
  market_products: {
    read: through('market_id', 'markets', canSeeMarket),
    insert: {
      columns: 'market_id name image_url unit_price supplier source_url max_quantity min_quantity',
      check: () => `$market_id IN (SELECT id FROM markets WHERE creator_id = $me AND status IN ('draft', 'open'))`,
    },
  },
  market_stats: { read: everyone },
  market_selections: { read: either(own('buyer_id'), myMarkets('market_id'), staff) },
  market_payments: { read: own('user_id') },
  market_refund_events: { read: either(own('user_id'), staff) },
  market_allocations: {
    read: either(me => !!me && `market_selection_id IN (SELECT id FROM market_selections WHERE buyer_id = $me OR market_id IN (SELECT id FROM markets WHERE creator_id = $me))`, staff),
    update: [{ allow: me => !!me && `market_selection_id IN (SELECT id FROM market_selections WHERE market_id IN (SELECT id FROM markets WHERE creator_id = $me))`, columns: 'status' }],
  },

  posts: {
    read: everyone,
    insert: { columns: 'content image_url poll_question poll_options', set: me => ({ user_id: me.id }) },
    delete: either(own('user_id'), admin),
  },
  comments: {
    read: everyone,
    insert: { columns: 'post_id pool_id parent_id content', set: me => ({ user_id: me.id }) },
    delete: either(own('user_id'), admin),
  },
  poll_votes: {
    read: everyone,
    insert: { columns: 'post_id option_index', set: me => ({ user_id: me.id }) },
    delete: own('user_id'),
  },
  likes: {
    read: own('user_id'),
    insert: { columns: 'pool_id', set: me => ({ user_id: me.id }) },
    delete: own('user_id'),
  },
  follows: {
    read: everyone,
    insert: { columns: 'following_id', set: me => ({ follower_id: me.id }), check: () => '$following_id <> $me' },
    delete: own('follower_id'),
  },
  organizer_reviews: {
    read: everyone,
    insert: {
      columns: 'organizer_id pool_id rating comment',
      set: me => ({ reviewer_id: me.id }),
      // Only somebody who bought in that organizer's pool can rate them.
      check: () => `$organizer_id <> $me AND $pool_id IN (SELECT c.pool_id FROM pool_contributions c JOIN pools p ON p.id = c.pool_id WHERE c.user_id = $me AND c.status = 'confirmed' AND p.organizer_id = $organizer_id)`,
    },
  },
  dispute_flags: {
    read: either(own('flagger_id'), me => !!me && 'pool_id IN (SELECT id FROM pools WHERE organizer_id = $me)', admin),
    update: [{ allow: admin, columns: 'status admin_notes' }],
  },
  verification_requests: {
    read: either(own('user_id'), admin),
    insert: {
      columns: 'id_document_url selfie_url',
      set: me => ({ user_id: me.id, status: 'pending' }),
      // Their own private uploads only, so an admin never opens a planted link.
      check: () => `substr($id_document_url, 1, length($me) + 15) = '/api/files/kyc/' || $me AND substr($selfie_url, 1, length($me) + 15) = '/api/files/kyc/' || $me
        AND EXISTS (SELECT 1 FROM profiles WHERE id = $me AND kyc_status IN ('none', 'rejected'))`,
    },
    // Decided in worker/functions/review-id.ts.
  },

  chat_rooms: {
    read: me => !!me && through('pool_id', 'pools', canSeePool)(me),
    insert: { columns: 'pool_id', check: me => { const r = canSeePool(me); return typeof r === 'string' ? `$pool_id IN (SELECT id FROM pools WHERE ${r})` : null } },
  },
  messages: {
    read: me => !!me && through('chat_room_id', 'chat_rooms', through('pool_id', 'pools', canSeePool))(me),
    insert: {
      columns: 'chat_room_id content',
      set: me => ({ sender_id: me.id }),
      check: me => { const r = through('pool_id', 'pools', canSeePool)(me); return typeof r === 'string' ? `$chat_room_id IN (SELECT id FROM chat_rooms WHERE ${r})` : null },
    },
    delete: own('sender_id'),
  },
  dms: {
    read: either(own('sender_id'), own('recipient_id')),
    insert: { columns: 'recipient_id pool_id content', set: me => ({ sender_id: me.id }) },
    update: [{ allow: own('recipient_id'), columns: 'read' }],
    delete: own('sender_id'),
  },
  groups: {
    read: either(own('creator_id'), me => !!me && `id IN (${MY_GROUPS})`),
    insert: { columns: 'name description cover_image_url', set: me => ({ creator_id: me.id }) },
    update: [{ allow: own('creator_id'), columns: 'name description cover_image_url' }],
    delete: own('creator_id'),
  },
  group_members: {
    read: either(own('user_id'), inMyGroups),
    // Joining yourself, or a group admin adding someone. Always as a plain member.
    insert: {
      columns: 'group_id user_id',
      set: () => ({ role: 'member' }),
      check: () => `($user_id = $me OR $group_id IN (${MY_ADMIN_GROUPS}))`,
    },
    delete: me => !!me && `(user_id = $me OR group_id IN (${MY_ADMIN_GROUPS}))`,
  },
  group_messages: {
    read: inMyGroups,
    insert: {
      columns: 'group_id content message_type reference_id',
      set: me => ({ sender_id: me.id }),
      check: () => `$group_id IN (${MY_GROUPS})`,
    },
    delete: either(own('sender_id'), admin),
  },
  share_events: {
    read: either(own('shared_by_user_id'), staff),
    insert: { columns: 'pool_id market_id destination_type destination_id platform', set: me => ({ shared_by_user_id: me.id }) },
  },
  notifications: {
    read: own('user_id'),
    insert: { allow: admin, columns: 'user_id title body type pool_id' },
    update: [{ allow: own('user_id'), columns: 'read' }],
    delete: own('user_id'),
  },
  sms_messages: { read: staff },
  sms_opt_outs: {
    read: own('user_id'),
    insert: { columns: '', set: me => ({ user_id: me.id }), upsertOn: 'user_id' },
    delete: own('user_id'),
  },
  notification_preferences: {
    read: own('user_id'),
    insert: { columns: 'category channel enabled', set: me => ({ user_id: me.id }), upsertOn: 'user_id,category,channel' },
  },
  push_subscriptions: {
    read: own('user_id'),
    insert: { columns: 'endpoint keys_auth keys_p256dh user_agent', set: me => ({ user_id: me.id }), upsertOn: 'endpoint' },
    delete: own('user_id'),
  },
}

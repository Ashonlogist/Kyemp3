-- Kyemp3 on Cloudflare D1 (SQLite).
--
-- D1 has no row-level security, so who may read or change what is decided in
-- worker/tables.ts. Times are UTC text like 2026-12-22T09:30:00.000Z, which
-- sort and compare correctly as text. Money is in GHS.

-- Sign-in. Kept apart from profiles so a password hash can never be read
-- through the data API.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Only hashes of the tokens are stored, so this table can't be used to sign in.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

-- Recent sign-in, sign-up and reset attempts, for slowing down guessing.
CREATE TABLE auth_attempts (
  key TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX auth_attempts_idx ON auth_attempts (key, at);

CREATE TABLE profiles (
  id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  phone TEXT,
  display_name TEXT,
  email TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  trust_score REAL NOT NULL DEFAULT 0,
  avatar_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  is_verified INTEGER NOT NULL DEFAULT 0,
  kyc_status TEXT NOT NULL DEFAULT 'none',
  kyc_data TEXT DEFAULT '{}',
  bio TEXT,
  location TEXT,
  website TEXT,
  social_handle TEXT,
  followers_count INTEGER NOT NULL DEFAULT 0 CHECK (followers_count IS NULL OR typeof(followers_count) = 'integer'),
  following_count INTEGER NOT NULL DEFAULT 0 CHECK (following_count IS NULL OR typeof(following_count) = 'integer'),
  phone_verified INTEGER NOT NULL DEFAULT 0,
  verification_level TEXT NOT NULL DEFAULT 'none',
  CHECK (kyc_status IN ('none', 'pending', 'verified', 'rejected')),
  UNIQUE (phone),
  CHECK (role IN ('member', 'staff', 'admin')),
  CHECK (verification_level IN ('none', 'blue', 'green', 'gray', 'gold'))
);

CREATE TABLE groups (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT,
  creator_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE pools (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  organizer_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'open', 'confirmed_purchasing', 'purchased', 'fulfilled', 'failed_refunded', 'cancelled')),
  deadline TEXT NOT NULL,
  supplier_link TEXT,
  unit_bulk_price REAL,
  moq_units INTEGER CHECK (moq_units IS NULL OR typeof(moq_units) = 'integer'),
  price_per_participant REAL,
  provider_name TEXT,
  normal_price REAL,
  discounted_price REAL,
  required_participants INTEGER CHECK (required_participants IS NULL OR typeof(required_participants) = 'integer'),
  instrument_name TEXT,
  price_per_unit REAL,
  min_units_required INTEGER CHECK (min_units_required IS NULL OR typeof(min_units_required) = 'integer'),
  total_amount_needed REAL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  confirmed_at TEXT,
  purchased_at TEXT,
  fulfilled_at TEXT,
  visibility TEXT NOT NULL DEFAULT 'public',
  group_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
  CHECK (pool_type IN ('product', 'service', 'investment')),
  CHECK (visibility IN ('private', 'public'))
);

CREATE TABLE chat_rooms (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  pool_id TEXT REFERENCES pools(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE posts (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content TEXT,
  image_url TEXT,
  poll_question TEXT,
  poll_options TEXT DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE comments (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
  pool_id TEXT REFERENCES pools(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((post_id IS NULL) <> (pool_id IS NULL))
);

CREATE TABLE dispute_flags (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  pool_id TEXT NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  flagger_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  admin_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status IN ('open', 'resolved', 'dismissed'))
);

CREATE TABLE dms (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_id TEXT REFERENCES pools(id) ON DELETE SET NULL,
  content TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE follows (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  follower_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  following_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (follower_id, following_id)
);

CREATE TABLE group_members (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (group_id, user_id),
  CHECK (role IN ('owner', 'admin', 'member'))
);

CREATE TABLE group_messages (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  message_type TEXT NOT NULL DEFAULT 'text',
  reference_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (message_type IN ('text', 'pool_share', 'market_share'))
);

CREATE TABLE likes (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_id TEXT NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (user_id, pool_id)
);

CREATE TABLE markets (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  creator_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  visibility TEXT NOT NULL DEFAULT 'public',
  group_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
  close_at TEXT,
  shipping_fee_ghs REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (shipping_fee_ghs >= 0),
  CHECK (status IN ('draft', 'open', 'closed', 'fulfilled', 'cancelled')),
  CHECK (visibility IN ('private', 'public'))
);

CREATE TABLE market_products (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  market_id TEXT NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  image_url TEXT,
  unit_price REAL NOT NULL,
  supplier TEXT NOT NULL DEFAULT '',
  source_url TEXT,
  max_quantity INTEGER CHECK (max_quantity IS NULL OR typeof(max_quantity) = 'integer'),
  min_quantity INTEGER CHECK (min_quantity IS NULL OR typeof(min_quantity) = 'integer'),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((max_quantity IS NULL) OR (max_quantity > 0)),
  CHECK ((min_quantity IS NULL) OR (min_quantity > 0)),
  CHECK (unit_price > 0)
);

CREATE TABLE market_selections (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  market_id TEXT NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
  market_product_id TEXT NOT NULL REFERENCES market_products(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity IS NULL OR typeof(quantity) = 'integer'),
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  paystack_reference TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  fee_ghs REAL NOT NULL DEFAULT 0,
  processing_fee_ghs REAL NOT NULL DEFAULT 0,
  CHECK (amount > 0),
  CHECK (fee_ghs >= 0),
  UNIQUE (market_id, market_product_id, buyer_id),
  CHECK (processing_fee_ghs >= 0),
  CHECK (quantity > 0),
  CHECK (status IN ('pending', 'confirmed', 'paid', 'refunded', 'cancelled'))
);

CREATE TABLE market_allocations (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  market_selection_id TEXT NOT NULL REFERENCES market_selections(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  shipping_allocated REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (market_selection_id),
  CHECK (status IN ('pending', 'handed_over', 'shipped', 'paid'))
);

CREATE TABLE market_payments (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  market_id TEXT NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  paystack_reference TEXT NOT NULL,
  paystack_status TEXT NOT NULL,
  channel TEXT,
  metadata TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (paystack_reference)
);

CREATE TABLE market_refund_events (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  market_selection_id TEXT NOT NULL REFERENCES market_selections(id) ON DELETE CASCADE,
  market_id TEXT NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  paystack_refund_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status IN ('pending', 'processed', 'failed'))
);

CREATE TABLE messages (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  chat_room_id TEXT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE notification_preferences (
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  channel TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (category IN ('payments', 'fulfillment', 'social', 'account')),
  CHECK (channel IN ('email', 'sms', 'push')),
  PRIMARY KEY (user_id, category, channel)
);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'info',
  read INTEGER NOT NULL DEFAULT 0,
  pool_id TEXT REFERENCES pools(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE organizer_reviews (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  organizer_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reviewer_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_id TEXT NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating IS NULL OR typeof(rating) = 'integer'),
  comment TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (pool_id, reviewer_id),
  CHECK ((rating >= 1) AND (rating <= 5))
);

CREATE TABLE pool_contributions (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  pool_id TEXT NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  units INTEGER NOT NULL DEFAULT 1 CHECK (units IS NULL OR typeof(units) = 'integer'),
  status TEXT NOT NULL DEFAULT 'pending',
  paystack_reference TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  fulfillment_status TEXT DEFAULT 'pending' CHECK (fulfillment_status IN ('pending', 'ready_pickup', 'out_for_delivery', 'delivered')),
  paystack_access_code TEXT,
  fulfillment_method TEXT CHECK (fulfillment_method IN ('pickup', 'delivery')),
  pickup_code TEXT,
  pickup_verified_at TEXT,
  delivery_partner TEXT,
  delivery_tracking_ref TEXT,
  delivery_fee_ghs REAL,
  delivered_at TEXT,
  fee_ghs REAL NOT NULL DEFAULT 0,
  processing_fee_ghs REAL NOT NULL DEFAULT 0,
  CHECK (amount > 0),
  CHECK (fee_ghs >= 0),
  UNIQUE (pool_id, user_id),
  CHECK (processing_fee_ghs >= 0),
  CHECK (status IN ('pending', 'confirmed', 'refunded', 'failed')),
  CHECK (units > 0)
);

CREATE TABLE payments (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  contribution_id TEXT REFERENCES pool_contributions(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_id TEXT NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  paystack_reference TEXT NOT NULL,
  paystack_status TEXT NOT NULL,
  channel TEXT,
  metadata TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (paystack_reference)
);

CREATE TABLE payout_accounts (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  organizer_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_code TEXT NOT NULL,
  recipient_type TEXT NOT NULL,
  bank_code TEXT NOT NULL,
  bank_name TEXT,
  account_name TEXT,
  account_number_masked TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'GHS',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (recipient_code),
  CHECK (recipient_type IN ('ghipss', 'mobile_money'))
);

CREATE TABLE payout_transfers (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  pool_id TEXT NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  amount_ghs REAL NOT NULL,
  recipient_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  payout_account_id TEXT REFERENCES payout_accounts(id) ON DELETE SET NULL,
  recipient_code TEXT NOT NULL,
  triggered_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  transfer_code TEXT,
  paystack_reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  transfer_fee_ghs REAL NOT NULL DEFAULT 0,
  CHECK (amount_ghs > 0),
  CHECK (status IN ('pending', 'success', 'failed', 'otp')),
  CHECK (transfer_fee_ghs >= 0)
);

CREATE TABLE poll_votes (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  option_index INTEGER NOT NULL CHECK (option_index IS NULL OR typeof(option_index) = 'integer'),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (post_id, user_id)
);

CREATE TABLE pool_status_history (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  pool_id TEXT NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  from_status TEXT CHECK (from_status IN ('pending_approval', 'open', 'confirmed_purchasing', 'purchased', 'fulfilled', 'failed_refunded', 'cancelled')),
  to_status TEXT NOT NULL CHECK (to_status IN ('pending_approval', 'open', 'confirmed_purchasing', 'purchased', 'fulfilled', 'failed_refunded', 'cancelled')),
  actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  keys_auth TEXT NOT NULL,
  keys_p256dh TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (endpoint)
);

CREATE TABLE refund_events (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  contribution_id TEXT REFERENCES pool_contributions(id) ON DELETE SET NULL,
  pool_id TEXT NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  paystack_refund_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status IN ('pending', 'processed', 'failed'))
);

CREATE TABLE saved_payment_methods (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  paystack_authorization_code TEXT NOT NULL,
  last4 TEXT NOT NULL,
  card_type TEXT,
  brand TEXT,
  bank TEXT,
  exp_month TEXT,
  exp_year TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (paystack_authorization_code),
  UNIQUE (user_id, paystack_authorization_code)
);

CREATE TABLE share_events (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  pool_id TEXT REFERENCES pools(id) ON DELETE SET NULL,
  market_id TEXT REFERENCES markets(id) ON DELETE SET NULL,
  shared_by_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  destination_type TEXT NOT NULL,
  destination_id TEXT,
  platform TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (destination_type IN ('dm', 'group', 'external_social'))
);

CREATE TABLE verification_requests (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  id_document_url TEXT,
  selfie_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_notes TEXT,
  reviewed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status IN ('pending', 'approved', 'rejected'))
);

-- Money that arrived for an order that was since replaced, edited or already
-- paid. It's sent straight back; this makes sure that only happens once.
CREATE TABLE stray_payments (
  paystack_reference TEXT PRIMARY KEY,
  user_id TEXT,
  amount REAL NOT NULL,
  refund_ghs REAL NOT NULL,
  paystack_refund_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'failed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE VIEW pool_stats AS
SELECT pool_id,
  COUNT(DISTINCT user_id) AS participant_count,
  SUM(units) AS contribution_count,
  ROUND(SUM(amount), 2) AS total_raised
FROM pool_contributions WHERE status = 'confirmed' GROUP BY pool_id;

CREATE VIEW market_stats AS
SELECT market_id,
  COUNT(DISTINCT buyer_id) AS buyer_count,
  COUNT(*) AS selection_count,
  ROUND(SUM(amount), 2) AS total_raised
FROM market_selections WHERE status IN ('confirmed', 'paid') GROUP BY market_id;

-- One chat room per pool, and one live refund or payout at a time, however
-- many requests arrive at once.
CREATE UNIQUE INDEX chat_rooms_pool_idx ON chat_rooms (pool_id);
CREATE UNIQUE INDEX refund_events_live_idx ON refund_events (contribution_id) WHERE status IN ('pending', 'processed');
CREATE UNIQUE INDEX payout_transfers_live_idx ON payout_transfers (pool_id) WHERE status IN ('pending', 'otp', 'success');

CREATE INDEX pools_deadline_idx ON pools (deadline);
CREATE INDEX pools_organizer_idx ON pools (organizer_id);
CREATE INDEX pools_type_idx ON pools (pool_type);
CREATE INDEX contributions_user_idx ON pool_contributions (user_id);
CREATE INDEX contributions_status_idx ON pool_contributions (status);
CREATE INDEX payments_pool_idx ON payments (pool_id);
CREATE INDEX payments_user_idx ON payments (user_id);
CREATE INDEX refunds_pool_idx ON refund_events (pool_id);
CREATE INDEX refunds_user_idx ON refund_events (user_id);
CREATE INDEX notifications_read_idx ON notifications (user_id, read);
CREATE INDEX reviews_organizer_idx ON organizer_reviews (organizer_id);
CREATE INDEX disputes_pool_idx ON dispute_flags (pool_id);
CREATE INDEX disputes_status_idx ON dispute_flags (status);
CREATE INDEX follows_following_idx ON follows (following_id);
CREATE INDEX likes_pool_idx ON likes (pool_id);
CREATE INDEX messages_sender_idx ON messages (sender_id);
CREATE INDEX dms_recipient_idx ON dms (recipient_id);
CREATE INDEX dms_sender_idx ON dms (sender_id);
CREATE INDEX dms_pool_idx ON dms (pool_id);
CREATE INDEX verification_user_idx ON verification_requests (user_id);
CREATE INDEX verification_status_idx ON verification_requests (status);
CREATE INDEX posts_user_idx ON posts (user_id);
CREATE INDEX posts_created_idx ON posts (created_at DESC);
CREATE INDEX comments_post_idx ON comments (post_id);
CREATE INDEX comments_pool_idx ON comments (pool_id);
CREATE INDEX comments_parent_idx ON comments (parent_id);
CREATE INDEX pools_status_idx ON pools (status);
CREATE INDEX pool_status_history_pool_idx ON pool_status_history (pool_id, created_at DESC);
CREATE INDEX payout_accounts_organizer_idx ON payout_accounts (organizer_id);
CREATE INDEX payout_transfers_pool_idx ON payout_transfers (pool_id);
CREATE INDEX payout_transfers_recipient_idx ON payout_transfers (recipient_id);
CREATE INDEX payout_transfers_created_idx ON payout_transfers (created_at DESC);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);
CREATE INDEX groups_creator_idx ON groups (creator_id);
CREATE INDEX group_members_user_idx ON group_members (user_id);
CREATE INDEX markets_status_idx ON markets (status);
CREATE INDEX markets_creator_idx ON markets (creator_id);
CREATE INDEX markets_close_at_idx ON markets (close_at);
CREATE INDEX market_products_market_idx ON market_products (market_id);
CREATE INDEX market_selections_market_idx ON market_selections (market_id);
CREATE INDEX market_selections_buyer_idx ON market_selections (buyer_id);
CREATE INDEX market_selections_ref_idx ON market_selections (paystack_reference);
CREATE INDEX market_payments_market_idx ON market_payments (market_id);
CREATE INDEX market_payments_user_idx ON market_payments (user_id);
CREATE INDEX group_messages_group_idx ON group_messages (group_id, created_at);
CREATE INDEX share_events_user_idx ON share_events (shared_by_user_id);
CREATE INDEX share_events_created_idx ON share_events (created_at);
CREATE INDEX market_refund_events_selection_idx ON market_refund_events (market_selection_id);
CREATE INDEX market_refund_events_refund_idx ON market_refund_events (paystack_refund_id);
CREATE INDEX contributions_ref_idx ON pool_contributions (paystack_reference);
CREATE INDEX messages_created_idx ON messages (chat_room_id, created_at);

CREATE TRIGGER follows_added AFTER INSERT ON follows BEGIN
  UPDATE profiles SET following_count = following_count + 1 WHERE id = NEW.follower_id;
  UPDATE profiles SET followers_count = followers_count + 1 WHERE id = NEW.following_id;
END;
CREATE TRIGGER follows_removed AFTER DELETE ON follows BEGIN
  UPDATE profiles SET following_count = following_count - 1 WHERE id = OLD.follower_id;
  UPDATE profiles SET followers_count = followers_count - 1 WHERE id = OLD.following_id;
END;

CREATE TRIGGER pools_status_history AFTER UPDATE OF status ON pools WHEN NEW.status <> OLD.status BEGIN
  INSERT INTO pool_status_history (pool_id, from_status, to_status) VALUES (OLD.id, OLD.status, NEW.status);
END;

CREATE TRIGGER groups_seed_owner AFTER INSERT ON groups BEGIN
  INSERT INTO group_members (group_id, user_id, role) VALUES (NEW.id, NEW.creator_id, 'owner');
END;

-- An organizer's trust score is the average of their reviews.
CREATE TRIGGER reviews_score AFTER INSERT ON organizer_reviews BEGIN
  UPDATE profiles SET trust_score = (SELECT ROUND(AVG(rating), 1) FROM organizer_reviews WHERE organizer_id = NEW.organizer_id)
  WHERE id = NEW.organizer_id;
END;

CREATE TRIGGER verification_submitted AFTER INSERT ON verification_requests BEGIN
  UPDATE profiles SET kyc_status = 'pending' WHERE id = NEW.user_id;
END;

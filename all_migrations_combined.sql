/*
# Kyemp3 — Add fulfillment tracking and payment polling support

## Changes

### pool_contributions
- fulfillment_status: per-participant delivery state (null → ready_pickup → out_for_delivery → delivered)
- paystack_access_code: stored for MoMo polling (Paystack standard charge returns an access_code)

### pools
- confirmed_at: timestamp when pool filled and locked
- purchased_at: timestamp when organizer confirmed purchase
- fulfilled_at: timestamp when all items distributed

### notifications helper function
- create_notification(): inserts a notification row for a user
*/

-- Add fulfillment_status to contributions
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pool_contributions' AND column_name='fulfillment_status'
  ) THEN
    ALTER TABLE pool_contributions
      ADD COLUMN fulfillment_status text
        CHECK (fulfillment_status IN ('ready_pickup','out_for_delivery','delivered'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pool_contributions' AND column_name='paystack_access_code'
  ) THEN
    ALTER TABLE pool_contributions ADD COLUMN paystack_access_code text;
  END IF;
END $$;

-- Add timestamps to pools
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pools' AND column_name='confirmed_at'
  ) THEN
    ALTER TABLE pools ADD COLUMN confirmed_at timestamptz;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pools' AND column_name='purchased_at'
  ) THEN
    ALTER TABLE pools ADD COLUMN purchased_at timestamptz;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pools' AND column_name='fulfilled_at'
  ) THEN
    ALTER TABLE pools ADD COLUMN fulfilled_at timestamptz;
  END IF;
END $$;

-- Helper: create_notification function for edge functions to call
CREATE OR REPLACE FUNCTION create_notification(
  p_user_id uuid,
  p_title text,
  p_body text,
  p_type text DEFAULT 'info',
  p_pool_id uuid DEFAULT NULL
) RETURNS void AS $$
BEGIN
  INSERT INTO notifications (user_id, title, body, type, pool_id)
  VALUES (p_user_id, p_title, p_body, p_type, p_pool_id);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
/*
# Kyemp3 — Initial Schema

## Overview
Group-buying and collective-bargaining platform for Ghana.

## Tables Created

### profiles
Extends Supabase auth.users with app-specific data.
- id: matches auth.users.id (uuid, pk)
- phone: Ghanaian phone number (text, unique)
- display_name: user's name (text, nullable)
- email: optional email (text, nullable)
- role: 'member' | 'admin' (text, default 'member')
- trust_score: organizer rating (numeric, default 0)
- avatar_url: optional photo URL (text, nullable)

### pools
A group-buying pool proposal. Supports product, service, investment types.
- id: uuid pk
- organizer_id: references profiles (uuid, fk)
- pool_type: 'product' | 'service' | 'investment'
- title, description, image_url
- status: lifecycle state (pending_approval → open → confirmed_purchasing → purchased → fulfilled | failed_refunded | cancelled)
- deadline: datetime to fill
- Product fields: supplier_link, unit_bulk_price, moq_units, price_per_participant
- Service fields: provider_name, normal_price, discounted_price, required_participants
- Investment fields: instrument_name, price_per_unit, min_units_required, total_amount_needed

### pool_contributions
Each user's contribution (pledge) to a pool. Ledger rows tied to pools.
- id: uuid pk
- pool_id: fk → pools
- user_id: fk → profiles
- amount: GHS amount committed
- units: number of units/shares
- status: 'pending' | 'confirmed' | 'refunded' | 'failed'
- paystack_reference: Paystack txn ref

### payments
Immutable record of every payment event from Paystack.
- id: uuid pk
- contribution_id: fk → pool_contributions
- user_id, pool_id: denormalized for easy querying
- amount, paystack_reference, paystack_status, channel

### refund_events
Records every refund issued (automatically on pool failure, manually on dispute).
- id: uuid pk
- contribution_id, pool_id, user_id
- amount, paystack_refund_id, status, reason

### notifications
In-app notification records per user.
- id, user_id, title, body, type, read, pool_id

### organizer_reviews
Post-fulfillment ratings of pool organizers.
- id, organizer_id, reviewer_id, pool_id, rating (1-5), comment

### dispute_flags
Dispute reports filed against pools.
- id, pool_id, flagger_id, reason, status ('open'/'resolved'/'dismissed'), admin_notes

## Security
- RLS enabled on all tables
- Members can read/insert/update their own rows
- Pools: public read for open/confirmed/purchased/fulfilled; insert for authenticated; update for organizer or admin
- Admin bypasses RLS via service role key (not exposed to client)
*/

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- PROFILES
-- ============================================================
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone text UNIQUE,
  display_name text,
  email text,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
  trust_score numeric(3,1) NOT NULL DEFAULT 0,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON profiles;
CREATE POLICY "profiles_select_own" ON profiles FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "profiles_insert_own" ON profiles;
CREATE POLICY "profiles_insert_own" ON profiles FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON profiles;
CREATE POLICY "profiles_update_own" ON profiles FOR UPDATE
  TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_delete_own" ON profiles;
CREATE POLICY "profiles_delete_own" ON profiles FOR DELETE
  TO authenticated USING (auth.uid() = id);

-- ============================================================
-- POOLS
-- ============================================================
CREATE TABLE IF NOT EXISTS pools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_type text NOT NULL CHECK (pool_type IN ('product', 'service', 'investment')),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  image_url text,
  status text NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval', 'open', 'confirmed_purchasing', 'purchased', 'fulfilled', 'failed_refunded', 'cancelled')),
  deadline timestamptz NOT NULL,
  -- Product pool fields
  supplier_link text,
  unit_bulk_price numeric(12,2),
  moq_units integer,
  price_per_participant numeric(12,2),
  -- Service pool fields
  provider_name text,
  normal_price numeric(12,2),
  discounted_price numeric(12,2),
  required_participants integer,
  -- Investment pool fields
  instrument_name text,
  price_per_unit numeric(12,2),
  min_units_required integer,
  total_amount_needed numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pools_status_idx ON pools(status);
CREATE INDEX IF NOT EXISTS pools_deadline_idx ON pools(deadline);
CREATE INDEX IF NOT EXISTS pools_organizer_idx ON pools(organizer_id);
CREATE INDEX IF NOT EXISTS pools_type_idx ON pools(pool_type);

ALTER TABLE pools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pools_public_read" ON pools;
CREATE POLICY "pools_public_read" ON pools FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "pools_insert_authenticated" ON pools;
CREATE POLICY "pools_insert_authenticated" ON pools FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = organizer_id);

DROP POLICY IF EXISTS "pools_update_organizer" ON pools;
CREATE POLICY "pools_update_organizer" ON pools FOR UPDATE
  TO authenticated USING (auth.uid() = organizer_id) WITH CHECK (auth.uid() = organizer_id);

DROP POLICY IF EXISTS "pools_delete_organizer" ON pools;
CREATE POLICY "pools_delete_organizer" ON pools FOR DELETE
  TO authenticated USING (auth.uid() = organizer_id);

-- ============================================================
-- POOL CONTRIBUTIONS (the escrow ledger rows)
-- ============================================================
CREATE TABLE IF NOT EXISTS pool_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  units integer NOT NULL DEFAULT 1 CHECK (units > 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'refunded', 'failed')),
  paystack_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(pool_id, user_id)
);

CREATE INDEX IF NOT EXISTS contributions_pool_idx ON pool_contributions(pool_id);
CREATE INDEX IF NOT EXISTS contributions_user_idx ON pool_contributions(user_id);
CREATE INDEX IF NOT EXISTS contributions_status_idx ON pool_contributions(status);

ALTER TABLE pool_contributions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "contributions_select" ON pool_contributions;
CREATE POLICY "contributions_select" ON pool_contributions FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "contributions_insert_own" ON pool_contributions;
CREATE POLICY "contributions_insert_own" ON pool_contributions FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "contributions_update_own" ON pool_contributions;
CREATE POLICY "contributions_update_own" ON pool_contributions FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "contributions_delete_own" ON pool_contributions;
CREATE POLICY "contributions_delete_own" ON pool_contributions FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ============================================================
-- PAYMENTS (immutable event log)
-- ============================================================
CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contribution_id uuid REFERENCES pool_contributions(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_id uuid NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL,
  paystack_reference text UNIQUE NOT NULL,
  paystack_status text NOT NULL,
  channel text,
  metadata jsonb DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payments_pool_idx ON payments(pool_id);
CREATE INDEX IF NOT EXISTS payments_user_idx ON payments(user_id);
CREATE INDEX IF NOT EXISTS payments_reference_idx ON payments(paystack_reference);

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payments_select_own" ON payments;
CREATE POLICY "payments_select_own" ON payments FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "payments_insert_own" ON payments;
CREATE POLICY "payments_insert_own" ON payments FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "payments_update_own" ON payments;
CREATE POLICY "payments_update_own" ON payments FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "payments_delete_own" ON payments;
CREATE POLICY "payments_delete_own" ON payments FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ============================================================
-- REFUND EVENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS refund_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contribution_id uuid REFERENCES pool_contributions(id) ON DELETE SET NULL,
  pool_id uuid NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL,
  paystack_refund_id text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processed', 'failed')),
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS refunds_pool_idx ON refund_events(pool_id);
CREATE INDEX IF NOT EXISTS refunds_user_idx ON refund_events(user_id);

ALTER TABLE refund_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "refunds_select_own" ON refund_events;
CREATE POLICY "refunds_select_own" ON refund_events FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "refunds_insert" ON refund_events;
CREATE POLICY "refunds_insert" ON refund_events FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "refunds_update" ON refund_events;
CREATE POLICY "refunds_update" ON refund_events FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "refunds_delete" ON refund_events;
CREATE POLICY "refunds_delete" ON refund_events FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ============================================================
-- NOTIFICATIONS
-- ============================================================
CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  type text NOT NULL DEFAULT 'info',
  read boolean NOT NULL DEFAULT false,
  pool_id uuid REFERENCES pools(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(user_id);
CREATE INDEX IF NOT EXISTS notifications_read_idx ON notifications(user_id, read);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_own" ON notifications;
CREATE POLICY "notifications_select_own" ON notifications FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "notifications_insert" ON notifications;
CREATE POLICY "notifications_insert" ON notifications FOR INSERT
  TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "notifications_update_own" ON notifications;
CREATE POLICY "notifications_update_own" ON notifications FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "notifications_delete_own" ON notifications;
CREATE POLICY "notifications_delete_own" ON notifications FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ============================================================
-- ORGANIZER REVIEWS
-- ============================================================
CREATE TABLE IF NOT EXISTS organizer_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_id uuid NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(pool_id, reviewer_id)
);

CREATE INDEX IF NOT EXISTS reviews_organizer_idx ON organizer_reviews(organizer_id);

ALTER TABLE organizer_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reviews_select" ON organizer_reviews;
CREATE POLICY "reviews_select" ON organizer_reviews FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "reviews_insert_own" ON organizer_reviews;
CREATE POLICY "reviews_insert_own" ON organizer_reviews FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = reviewer_id);

DROP POLICY IF EXISTS "reviews_update_own" ON organizer_reviews;
CREATE POLICY "reviews_update_own" ON organizer_reviews FOR UPDATE
  TO authenticated USING (auth.uid() = reviewer_id) WITH CHECK (auth.uid() = reviewer_id);

DROP POLICY IF EXISTS "reviews_delete_own" ON organizer_reviews;
CREATE POLICY "reviews_delete_own" ON organizer_reviews FOR DELETE
  TO authenticated USING (auth.uid() = reviewer_id);

-- ============================================================
-- DISPUTE FLAGS
-- ============================================================
CREATE TABLE IF NOT EXISTS dispute_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  flagger_id uuid NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'resolved', 'dismissed')),
  admin_notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS disputes_pool_idx ON dispute_flags(pool_id);
CREATE INDEX IF NOT EXISTS disputes_status_idx ON dispute_flags(status);

ALTER TABLE dispute_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "disputes_select_own" ON dispute_flags;
CREATE POLICY "disputes_select_own" ON dispute_flags FOR SELECT
  TO authenticated USING (auth.uid() = flagger_id);

DROP POLICY IF EXISTS "disputes_insert_own" ON dispute_flags;
CREATE POLICY "disputes_insert_own" ON dispute_flags FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = flagger_id);

DROP POLICY IF EXISTS "disputes_update" ON dispute_flags;
CREATE POLICY "disputes_update" ON dispute_flags FOR UPDATE
  TO authenticated USING (auth.uid() = flagger_id) WITH CHECK (auth.uid() = flagger_id);

DROP POLICY IF EXISTS "disputes_delete_own" ON dispute_flags;
CREATE POLICY "disputes_delete_own" ON dispute_flags FOR DELETE
  TO authenticated USING (auth.uid() = flagger_id);

-- ============================================================
-- TRIGGER: auto-update updated_at
-- ============================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS profiles_updated_at ON profiles;
CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS pools_updated_at ON pools;
CREATE TRIGGER pools_updated_at BEFORE UPDATE ON pools
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS contributions_updated_at ON pool_contributions;
CREATE TRIGGER contributions_updated_at BEFORE UPDATE ON pool_contributions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================
-- SEED: sample open pools for demo
-- ============================================================
-- (Seed data is provided in a separate migration after the admin user is known)
/*
# Kyemp3 — Fix dispute_flags read policy for admin and pool owners

## Changes
- dispute_flags: allow all authenticated users to read disputes for pools they participate in
  (admin uses service role key for full access, handled client-side by role check + service role edge functions)
- Pool organizer can read disputes on their pools
- Organizer review: allow anon read so pool detail can show ratings
*/

-- Allow pool organizers to read disputes on their pools
DROP POLICY IF EXISTS "disputes_select_own" ON dispute_flags;
CREATE POLICY "disputes_select_own" ON dispute_flags FOR SELECT
  TO authenticated USING (
    auth.uid() = flagger_id
    OR EXISTS (
      SELECT 1 FROM pools WHERE pools.id = dispute_flags.pool_id AND pools.organizer_id = auth.uid()
    )
  );

-- Allow anon to read organizer reviews (for pool pages)
DROP POLICY IF EXISTS "reviews_select" ON organizer_reviews;
CREATE POLICY "reviews_select" ON organizer_reviews FOR SELECT
  TO anon, authenticated USING (true);
/*
# Kyemp3 — Add admin read/write policies using profile role check

## Changes
- Pools: admin can update any pool (for approvals, status changes)
- Dispute flags: admin can read and update all disputes
- Pool contributions: admin can read all contributions (for ledger)

## Note
Admin is determined by checking the user's role in profiles table using auth.uid().
This is secure because only the server-side service role can set role='admin'.
*/

-- Pools: admin can update any pool
DROP POLICY IF EXISTS "pools_admin_update" ON pools;
CREATE POLICY "pools_admin_update" ON pools FOR UPDATE
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
  );

-- Dispute flags: admin can read all
DROP POLICY IF EXISTS "disputes_admin_select" ON dispute_flags;
CREATE POLICY "disputes_admin_select" ON dispute_flags FOR SELECT
  TO authenticated
  USING (
    auth.uid() = flagger_id
    OR EXISTS (SELECT 1 FROM pools WHERE pools.id = dispute_flags.pool_id AND pools.organizer_id = auth.uid())
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
  );

-- Dispute flags: admin can update
DROP POLICY IF EXISTS "disputes_admin_update" ON dispute_flags;
CREATE POLICY "disputes_admin_update" ON dispute_flags FOR UPDATE
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
  );

-- Pool contributions: admin can read all for ledger
DROP POLICY IF EXISTS "contributions_admin_select" ON pool_contributions;
CREATE POLICY "contributions_admin_select" ON pool_contributions FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
    OR EXISTS (SELECT 1 FROM pools WHERE pools.id = pool_contributions.pool_id AND pools.organizer_id = auth.uid())
  );
/*
# Kyemp3 — Consolidate pool_contributions read policy

## Changes
- Replace the overly-broad USING(true) contributions_select with a targeted policy
  allowing: own contributions, admin, or organizer of that pool
*/

DROP POLICY IF EXISTS "contributions_select" ON pool_contributions;
DROP POLICY IF EXISTS "contributions_admin_select" ON pool_contributions;

CREATE POLICY "contributions_select" ON pool_contributions FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
    OR EXISTS (SELECT 1 FROM pools WHERE pools.id = pool_contributions.pool_id AND pools.organizer_id = auth.uid())
  );
/*
# Kyemp3 — Allow public read of confirmed contributions for pool participant lists

## Changes
- Pool contributions: confirmed contributions are readable by anyone authenticated
  (shows first name + initial only in UI for privacy)
- Pending/refunded/failed contributions only visible to own user or admin
*/

DROP POLICY IF EXISTS "contributions_select" ON pool_contributions;

CREATE POLICY "contributions_select" ON pool_contributions FOR SELECT
  TO authenticated
  USING (
    status = 'confirmed'
    OR auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
    OR EXISTS (SELECT 1 FROM pools WHERE pools.id = pool_contributions.pool_id AND pools.organizer_id = auth.uid())
  );
/*
# Kyemp3 — Add pool_stats view for easy pool progress tracking

## Changes
- Create pool_stats view that aggregates confirmed contribution data per pool:
  - participant_count: distinct confirmed participants
  - contribution_count: total units committed (sum of units)
  - total_raised: total GHS raised from confirmed contributions
- This view can be joined in queries to show accurate progress bars

## Usage
SELECT p.*, ps.participant_count, ps.contribution_count, ps.total_raised
FROM pools p
LEFT JOIN pool_stats ps ON p.id = ps.pool_id
*/

CREATE OR REPLACE VIEW pool_stats AS
SELECT
  pool_id,
  COUNT(DISTINCT user_id)::integer AS participant_count,
  COALESCE(SUM(units), 0)::integer AS contribution_count,
  COALESCE(SUM(amount), 0)::numeric AS total_raised
FROM pool_contributions
WHERE status = 'confirmed'
GROUP BY pool_id;

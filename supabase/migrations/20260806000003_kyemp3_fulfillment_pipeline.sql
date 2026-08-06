/*
# Kyemp3 — Fulfillment Pipeline

## Goal
Turn the pool lifecycle into a real state machine with a full audit trail and a
separate staff fulfillment workflow, without weakening RLS.

## Changes

### Types
- pool_status enum (values match the existing text values exactly so the column
  cast is lossless)
- fulfillment_method enum ('pickup', 'delivery')
- fulfillment_status enum ('pending', 'ready_pickup', 'out_for_delivery', 'delivered')

### pools
- status converted from text CHECK to pool_status enum
- AFTER UPDATE OF status trigger records every transition in pool_status_history

### pool_status_history (new)
- Immutable audit log of every pool status change (from/to/actor/reason/time)
- Written by a SECURITY DEFINER trigger so NO writer (webhook, cron, edge
  function) can bypass the audit trail
- RLS: readable by admins + staff only; no direct INSERT/UPDATE/DELETE policies

### pool_contributions (the per-member order row)
- fulfillment_status converted to enum with default 'pending'
- New columns: fulfillment_method, pickup_code, pickup_verified_at,
  delivery_partner, delivery_tracking_ref, delivery_fee_ghs, delivered_at
- Escrow safety: direct UPDATE on this table is REVOKED from authenticated.
  Staff/admins may only update the fulfillment columns (column-level grant) on
  rows they are allowed to see, and all fulfillment transitions are executed by
  the kyemp3-fulfillment edge function using the service role.

### profiles
- role CHECK extended to allow 'staff'
*/

-- ============================================================
-- 1. ENUMS
-- ============================================================
DO $$ BEGIN
  CREATE TYPE pool_status AS ENUM (
    'pending_approval', 'open', 'confirmed_purchasing',
    'purchased', 'fulfilled', 'failed_refunded', 'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE fulfillment_method AS ENUM ('pickup', 'delivery');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE fulfillment_status AS ENUM (
    'pending', 'ready_pickup', 'out_for_delivery', 'delivered'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================
-- 2. POOLS: convert status to enum
-- ============================================================
ALTER TABLE pools ALTER COLUMN status DROP DEFAULT;
ALTER TABLE pools DROP CONSTRAINT IF EXISTS pools_status_check;
ALTER TABLE pools ALTER COLUMN status TYPE pool_status USING status::pool_status;
ALTER TABLE pools ALTER COLUMN status SET DEFAULT 'pending_approval'::pool_status;

-- ============================================================
-- 3. POOL STATUS HISTORY
-- ============================================================
CREATE TABLE IF NOT EXISTS pool_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  from_status pool_status,
  to_status pool_status NOT NULL,
  actor_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pool_status_history_pool_idx
  ON pool_status_history(pool_id, created_at DESC);

ALTER TABLE pool_status_history ENABLE ROW LEVEL SECURITY;

-- Readable by admins and staff only. No write policies: the only writer is the
-- trigger below (SECURITY DEFINER) and the service role (edge functions).
DROP POLICY IF EXISTS "pool_status_history_select_staff" ON pool_status_history;
CREATE POLICY "pool_status_history_select_staff" ON pool_status_history FOR SELECT
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
  );

-- Trigger: record every pool status transition regardless of writer.
CREATE OR REPLACE FUNCTION kyemp3_pool_status_change()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO pool_status_history (pool_id, from_status, to_status)
    VALUES (OLD.id, OLD.status, NEW.status);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS pools_status_history ON pools;
CREATE TRIGGER pools_status_history
  AFTER UPDATE OF status ON pools
  FOR EACH ROW EXECUTE FUNCTION kyemp3_pool_status_change();

-- ============================================================
-- 4. POOL CONTRIBUTIONS: fulfillment fields + escrow-safe updates
-- ============================================================
ALTER TABLE pool_contributions DROP CONSTRAINT IF EXISTS pool_contributions_fulfillment_status_check;
ALTER TABLE pool_contributions ALTER COLUMN fulfillment_status TYPE fulfillment_status
  USING fulfillment_status::text::fulfillment_status;
ALTER TABLE pool_contributions ALTER COLUMN fulfillment_status SET DEFAULT 'pending';

ALTER TABLE pool_contributions ADD COLUMN IF NOT EXISTS fulfillment_method fulfillment_method;
ALTER TABLE pool_contributions ADD COLUMN IF NOT EXISTS pickup_code text;
ALTER TABLE pool_contributions ADD COLUMN IF NOT EXISTS pickup_verified_at timestamptz;
ALTER TABLE pool_contributions ADD COLUMN IF NOT EXISTS delivery_partner text;
ALTER TABLE pool_contributions ADD COLUMN IF NOT EXISTS delivery_tracking_ref text;
ALTER TABLE pool_contributions ADD COLUMN IF NOT EXISTS delivery_fee_ghs numeric(10,2);
ALTER TABLE pool_contributions ADD COLUMN IF NOT EXISTS delivered_at timestamptz;

-- Members previously could UPDATE their own contribution rows (amount, status,
-- paystack_reference — escrow-sensitive). The app never does this: all writes go
-- through edge functions using the service role. Revoke table-level UPDATE so
-- members can never tamper with the escrow ledger, then grant ONLY the
-- fulfillment columns. Combined with the staff/admin UPDATE policy below this
-- means: members cannot update anything, staff/admins can update fulfillment
-- fields only.
REVOKE UPDATE ON pool_contributions FROM authenticated;

GRANT UPDATE (
  fulfillment_status, fulfillment_method, pickup_code, pickup_verified_at,
  delivery_partner, delivery_tracking_ref, delivery_fee_ghs, delivered_at
) ON pool_contributions TO authenticated;

DROP POLICY IF EXISTS "contributions_update_own" ON pool_contributions;
DROP POLICY IF EXISTS "contributions_staff_update" ON pool_contributions;
CREATE POLICY "contributions_staff_update" ON pool_contributions FOR UPDATE
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
  );

-- ============================================================
-- 5. PROFILES: allow 'staff' role
-- ============================================================
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('member', 'staff', 'admin'));

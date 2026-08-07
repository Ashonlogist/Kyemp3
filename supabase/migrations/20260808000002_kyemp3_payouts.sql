-- Payout bank details (3b: organizer/admins payout accounts) + audit trail.
--
-- payout_accounts: a recipient registered on Paystack (type 'ghipss' for a
-- Ghana bank account or 'mobile_money'). Only Paystack's recipient_code and
-- masked account number (last 4) are kept locally — never the full number.
--
-- Access control:
--   * A user can only manage their OWN payout account (organizer_id = self).
--   * Admins may READ any payout account (needed to initiate transfers), but
--     cannot create/edit another user's account.
--   * Staff have NO access at all.
--   * The kyemp3-payout-transfer edge function additionally enforces that the
--     recipient belongs to the pool's organizer, and is Admin-only.
--
-- payout_transfers: the audit record of every initiated transfer — who
-- triggered it, when, how much, to which recipient/pool. Readable by admins
-- and by the receiving organizer only. This is the escrow policy's
-- recordkeeping surface (rows are never deleted).

CREATE TABLE IF NOT EXISTS payout_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_code text NOT NULL UNIQUE,
  recipient_type text NOT NULL CHECK (recipient_type IN ('ghipss', 'mobile_money')),
  bank_code text NOT NULL,
  bank_name text,
  account_name text,
  account_number_masked text NOT NULL,
  currency text NOT NULL DEFAULT 'GHS',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payout_accounts_organizer_idx ON payout_accounts(organizer_id);

ALTER TABLE payout_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payout_accounts_select_own_or_admin" ON payout_accounts;
CREATE POLICY "payout_accounts_select_own_or_admin" ON payout_accounts FOR SELECT
  TO authenticated USING (
    auth.uid() = organizer_id
    OR (SELECT role FROM profiles WHERE id = auth.uid()) = 'admin'
  );

DROP POLICY IF EXISTS "payout_accounts_insert_own" ON payout_accounts;
CREATE POLICY "payout_accounts_insert_own" ON payout_accounts FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = organizer_id);

DROP POLICY IF EXISTS "payout_accounts_update_own" ON payout_accounts;
CREATE POLICY "payout_accounts_update_own" ON payout_accounts FOR UPDATE
  TO authenticated USING (auth.uid() = organizer_id) WITH CHECK (auth.uid() = organizer_id);

DROP POLICY IF EXISTS "payout_accounts_delete_own" ON payout_accounts;
CREATE POLICY "payout_accounts_delete_own" ON payout_accounts FOR DELETE
  TO authenticated USING (auth.uid() = organizer_id);

CREATE TABLE IF NOT EXISTS payout_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  amount_ghs numeric NOT NULL CHECK (amount_ghs > 0),
  recipient_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  payout_account_id uuid REFERENCES payout_accounts(id) ON DELETE SET NULL,
  recipient_code text NOT NULL,
  triggered_by uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  transfer_code text,
  paystack_reference text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed', 'otp')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payout_transfers_pool_idx ON payout_transfers(pool_id);
CREATE INDEX IF NOT EXISTS payout_transfers_recipient_idx ON payout_transfers(recipient_id);
CREATE INDEX IF NOT EXISTS payout_transfers_created_idx ON payout_transfers(created_at DESC);

ALTER TABLE payout_transfers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payout_transfers_select_admin_or_recipient" ON payout_transfers;
CREATE POLICY "payout_transfers_select_admin_or_recipient" ON payout_transfers FOR SELECT
  TO authenticated USING (
    (SELECT role FROM profiles WHERE id = auth.uid()) = 'admin'
    OR recipient_id = auth.uid()
  );

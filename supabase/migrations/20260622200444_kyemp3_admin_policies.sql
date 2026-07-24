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

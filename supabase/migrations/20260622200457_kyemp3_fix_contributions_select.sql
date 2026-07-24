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

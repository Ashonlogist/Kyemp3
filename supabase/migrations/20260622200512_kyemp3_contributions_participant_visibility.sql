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

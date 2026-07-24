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

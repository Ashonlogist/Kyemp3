-- ============================================================
-- Kyemp3 — Public follow lists
-- ============================================================
-- Allow anyone (signed in or not) to see follow relationships so
-- users can browse followers/following lists on any profile page.
-- Insert/delete stay restricted to the follower themselves.

DROP POLICY IF EXISTS "follows_select_own" ON follows;
CREATE POLICY "follows_select_public" ON follows FOR SELECT
  TO anon, authenticated USING (true);

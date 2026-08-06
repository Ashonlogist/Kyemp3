-- ============================================================
-- Kyemp3 — Admin total control + safe pool deletion
-- ============================================================
-- 1) Admins can update ANY profile row. This is required for:
--    - KYC verification approval (is_verified, kyc_status)
--    - Promoting/demoting staff (role management)
--    Only a currently-logged-in admin can do this.
-- 2) Admins can delete any pool (cascades to contributions).
-- 3) Organizers can only delete their own pool when NO money is
--    at risk (no pending or confirmed contributions).

-- 1) Profiles: admin update
DROP POLICY IF EXISTS "profiles_admin_update" ON profiles;
CREATE POLICY "profiles_admin_update" ON profiles FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'));

-- 2) Pools: admin delete any pool
DROP POLICY IF EXISTS "pools_admin_delete" ON pools;
CREATE POLICY "pools_admin_delete" ON pools FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'));

-- 3) Pools: organizer may only delete pools with no active money
DROP POLICY IF EXISTS "pools_delete_organizer" ON pools;
CREATE POLICY "pools_delete_organizer" ON pools FOR DELETE
  TO authenticated
  USING (
    auth.uid() = organizer_id
    AND NOT EXISTS (
      SELECT 1 FROM pool_contributions pc
      WHERE pc.pool_id = pools.id AND pc.status IN ('pending', 'confirmed')
    )
  );

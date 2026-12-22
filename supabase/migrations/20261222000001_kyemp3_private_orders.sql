-- Keep pickup codes and payment references private.
--
-- Until now any signed-in user could read every confirmed row in
-- pool_contributions, including pickup_code, paystack_reference and
-- paystack_access_code. Orders are now readable only by the buyer, staff and
-- admins. Organizers are left out on purpose: a pickup code is what releases
-- the goods, so only the buyer and the people handing over should see it.
--
-- Everything runs in one transaction, so the delete rule below is never
-- without its money check.

BEGIN;

-- 1) Does this pool hold (or is it about to hold) anyone's money?
--    The organizer delete policy used to look this up as the calling user.
--    With orders private, that lookup would find nothing and let organizers
--    delete funded pools, so it now runs with the definer's privileges.
CREATE OR REPLACE FUNCTION public.kyemp3_pool_has_money(p_pool uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.pool_contributions pc
    WHERE pc.pool_id = p_pool AND pc.status IN ('pending', 'confirmed')
  );
$$;

REVOKE ALL ON FUNCTION public.kyemp3_pool_has_money(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kyemp3_pool_has_money(uuid) TO authenticated;

DROP POLICY IF EXISTS "pools_delete_organizer" ON pools;
CREATE POLICY "pools_delete_organizer" ON pools FOR DELETE
  TO authenticated
  USING (auth.uid() = organizer_id AND NOT public.kyemp3_pool_has_money(id));

-- 2) Who is in a pool, for the row of faces on the pool page. Nothing about
--    what they paid or how they collect it.
CREATE OR REPLACE FUNCTION public.kyemp3_pool_members(p_pool uuid)
RETURNS TABLE (id uuid, display_name text, avatar_url text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pr.id, pr.display_name, pr.avatar_url
  FROM public.pool_contributions pc
  JOIN public.profiles pr ON pr.id = pc.user_id
  WHERE pc.pool_id = p_pool AND pc.status = 'confirmed'
  GROUP BY pr.id, pr.display_name, pr.avatar_url
  ORDER BY min(pc.created_at);
$$;

REVOKE ALL ON FUNCTION public.kyemp3_pool_members(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kyemp3_pool_members(uuid) TO authenticated;

-- 3) Orders: the buyer, staff and admins only.
DROP POLICY IF EXISTS "contributions_select" ON pool_contributions;
CREATE POLICY "contributions_select" ON pool_contributions FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
  );

COMMIT;

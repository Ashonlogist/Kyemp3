-- Fix infinite recursion in group_members RLS policies.
--
-- The original group_members_* policies checked membership by selecting from
-- group_members itself inside the policy expression. Postgres also applies RLS
-- to those inner subqueries, so the SELECT policy re-invoked itself and every
-- authenticated query failed with:
--   infinite recursion detected in policy for relation "group_members"
-- Because the pools/groups/markets/messages policies all reach into
-- group_members, ANY authenticated query on those tables (e.g. the /pools page
-- after sign-in) errored and returned zero rows, while anonymous queries were
-- unaffected.
--
-- Fix: move the membership checks into SECURITY DEFINER helpers that run with
-- the definer's privileges (bypassing RLS), breaking the recursion cycle. The
-- helpers only ever evaluate memberships for auth.uid(), so they cannot leak
-- other users' group memberships.

CREATE OR REPLACE FUNCTION public.is_group_member(check_group uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members gm
    WHERE gm.group_id = check_group
      AND gm.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_group_admin(check_group uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members gm
    WHERE gm.group_id = check_group
      AND gm.user_id = auth.uid()
      AND gm.role IN ('owner', 'admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_group_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_group_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_group_member(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_group_admin(uuid) TO anon, authenticated, service_role;

-- SELECT: members can list members of groups they belong to (plus their own row)
DROP POLICY IF EXISTS "group_members_select_member" ON group_members;
CREATE POLICY "group_members_select_member" ON group_members FOR SELECT
  TO authenticated
  USING (
    group_members.user_id = auth.uid()
    OR public.is_group_member(group_members.group_id)
  );

-- INSERT: join a group yourself, or have an owner/admin role in it
DROP POLICY IF EXISTS "group_members_insert_manage" ON group_members;
CREATE POLICY "group_members_insert_manage" ON group_members FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    OR public.is_group_admin(group_members.group_id)
  );

-- DELETE: leave your own membership, or have an owner/admin role in it
DROP POLICY IF EXISTS "group_members_delete_self" ON group_members;
CREATE POLICY "group_members_delete_self" ON group_members FOR DELETE
  TO authenticated USING (
    auth.uid() = user_id
    OR public.is_group_admin(group_members.group_id)
  );

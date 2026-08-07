-- Real admin delete-user function.
--
-- GoTrue's admin API deletes the auth.user as the restricted
-- supabase_auth_admin role, which fails when the cascade touches public
-- tables under RLS (e.g. follows). A privileged SECURITY DEFINER function
-- performing the same `DELETE FROM auth.users` cascades cleanly (the deferred
-- count triggers in 20260807000002 handle the profiles/pools count updates).
--
-- Only callable by an admin: auth.uid() is the JWT subject on the request,
-- so a caller-supplied id cannot be forged.

CREATE OR REPLACE FUNCTION kyemp3_admin_delete_user(uid uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Admin only';
  END IF;

  DELETE FROM auth.users WHERE id = uid;
END;
$$;

-- Remove debug helpers.
DROP FUNCTION IF EXISTS kyemp3_do_delete(uuid);
DROP FUNCTION IF EXISTS kyemp3_debug_delete_user(uuid);

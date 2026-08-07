/*
# Debug: surface the real Postgres error when deleting an auth user

Directly deletes the auth.users row (which cascades to profiles and children)
so we can see the raw SQL error that GoTrue's admin API swallows.
SECURITY DEFINER + admin-only so it isn't callable by anyone else.
*/

CREATE OR REPLACE FUNCTION kyemp3_debug_delete_user(uid uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  BEGIN
    SET LOCAL ROLE supabase_auth_admin;
    DELETE FROM auth.users WHERE id = uid;
    RESET ROLE;
    RETURN 'ok';
  EXCEPTION WHEN OTHERS THEN
    RETURN SQLERRM || ' [' || SQLSTATE || ']';
  END;
END;
$$;

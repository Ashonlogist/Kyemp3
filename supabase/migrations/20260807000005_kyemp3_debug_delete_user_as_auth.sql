-- Kept for history only: tries to reproduce GoTrue's delete as the
-- supabase_auth_admin role. SET ROLE / OWNER TO are not permitted for the
-- migration role in managed Supabase, so this stays a plain postgres-role
-- delete helper. Replaced by kyemp3_admin_delete_user (00006).
DROP FUNCTION IF EXISTS kyemp3_do_delete(uuid);

CREATE OR REPLACE FUNCTION kyemp3_debug_delete_user(uid uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  BEGIN
    DELETE FROM auth.users WHERE id = uid;
    RETURN 'ok';
  EXCEPTION WHEN OTHERS THEN
    RETURN SQLERRM || ' [' || SQLSTATE || ']';
  END;
END;
$$;

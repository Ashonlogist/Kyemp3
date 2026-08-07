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

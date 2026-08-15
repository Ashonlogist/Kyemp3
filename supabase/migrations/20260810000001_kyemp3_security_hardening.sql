-- ============================================================
-- SECURITY HARDENING
--
-- 1. Privilege escalation: profiles.role can no longer be set or
--    changed through the client (signup upsert or own-row update).
--    The only path is the admin-gated SECURITY DEFINER RPC below.
-- 2. Verification integrity: users cannot self-verify (is_verified /
--    verification_level become admin-RPC-only). kyc_status stays
--    client-writable so members can (re)submit KYC.
-- 3. Money integrity: pool_contributions / payments / refund_events
--    become server-write-only. Clients keep read access via the
--    existing SELECT policies; all writes go through edge functions
--    using the service role.
-- 4. Notifications: block cross-user inbox spam (member -> anyone).
-- ============================================================

-- ------------------------------------------------------------
-- 1 + 2) PROFILES: lock role + verification badge columns
-- ------------------------------------------------------------
REVOKE INSERT (role) ON profiles FROM anon, authenticated;
REVOKE UPDATE (role) ON profiles FROM anon, authenticated;
REVOKE UPDATE (is_verified, verification_level) ON profiles FROM anon, authenticated;

-- Admin-only RPC: change a user's platform role.
-- Fails for non-admins, self-changes, and invalid roles.
CREATE OR REPLACE FUNCTION kyemp3_set_user_role(p_user_id uuid, p_new_role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_admin boolean;
BEGIN
  SELECT (role = 'admin') INTO v_caller_admin FROM profiles WHERE id = auth.uid();
  IF NOT COALESCE(v_caller_admin, false) THEN
    RAISE EXCEPTION 'Only admins can change user roles';
  END IF;

  IF auth.uid() = p_user_id THEN
    RAISE EXCEPTION 'You cannot change your own role';
  END IF;

  IF p_new_role NOT IN ('member', 'staff', 'admin') THEN
    RAISE EXCEPTION 'Invalid role: %', p_new_role;
  END IF;

  UPDATE profiles SET role = p_new_role WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION kyemp3_set_user_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION kyemp3_set_user_role(uuid, text) TO authenticated;

-- Admin-only RPC: set a user's verification badge level.
-- p_kyc_status is optional (used by the KYC approval flow).
CREATE OR REPLACE FUNCTION kyemp3_set_verification(
  p_user_id uuid,
  p_verified boolean,
  p_level text,
  p_kyc_status text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_admin boolean;
BEGIN
  SELECT (role = 'admin') INTO v_caller_admin FROM profiles WHERE id = auth.uid();
  IF NOT COALESCE(v_caller_admin, false) THEN
    RAISE EXCEPTION 'Only admins can change verification status';
  END IF;

  IF p_verified AND p_level NOT IN ('gray', 'green', 'blue', 'gold') THEN
    RAISE EXCEPTION 'Invalid verification level: %', p_level;
  END IF;

  IF p_kyc_status IS NOT NULL AND p_kyc_status NOT IN ('pending', 'verified', 'rejected') THEN
    RAISE EXCEPTION 'Invalid KYC status: %', p_kyc_status;
  END IF;

  UPDATE profiles
     SET is_verified = p_verified,
         verification_level = p_level,
         kyc_status = COALESCE(p_kyc_status, kyc_status)
   WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION kyemp3_set_verification(uuid, boolean, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION kyemp3_set_verification(uuid, boolean, text, text) TO authenticated;

-- ------------------------------------------------------------
-- 3) MONEY INTEGRITY: server-write-only tables
-- ------------------------------------------------------------
-- pool_contributions: table-level UPDATE stays as-is (the fulfillment
-- migration already limits it to staff/admin and to fulfillment columns).
-- Block client INSERT and DELETE; members cannot fabricate contributions
-- or silently remove their escrow rows.
REVOKE INSERT, DELETE ON pool_contributions FROM anon, authenticated;

DROP POLICY IF EXISTS "contributions_insert_own" ON pool_contributions;
DROP POLICY IF EXISTS "contributions_delete_own" ON pool_contributions;

-- payments: immutable event log, written only by edge functions.
REVOKE INSERT, UPDATE, DELETE ON payments FROM anon, authenticated;

DROP POLICY IF EXISTS "payments_insert_own" ON payments;
DROP POLICY IF EXISTS "payments_update_own" ON payments;
DROP POLICY IF EXISTS "payments_delete_own" ON payments;

-- refund_events: written only by edge functions. The old policies
-- allowed ANY authenticated user to INSERT or UPDATE any refund row.
REVOKE INSERT, UPDATE, DELETE ON refund_events FROM anon, authenticated;

DROP POLICY IF EXISTS "refunds_insert" ON refund_events;
DROP POLICY IF EXISTS "refunds_update" ON refund_events;
DROP POLICY IF EXISTS "refunds_delete" ON refund_events;

-- ------------------------------------------------------------
-- 4) NOTIFICATIONS: admin-or-self inserts only
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "notifications_insert" ON notifications;
CREATE POLICY "notifications_insert" ON notifications FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
  );

-- create_notification RPC (used by edge-function dispatch with the
-- service role): block authenticated callers from targeting others.
CREATE OR REPLACE FUNCTION create_notification(
  p_user_id uuid,
  p_title text,
  p_body text,
  p_type text DEFAULT 'info',
  p_pool_id uuid DEFAULT NULL
) RETURNS void AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id THEN
    RAISE EXCEPTION 'You can only create notifications for yourself';
  END IF;
  INSERT INTO notifications (user_id, title, body, type, pool_id)
  VALUES (p_user_id, p_title, p_body, p_type, p_pool_id);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

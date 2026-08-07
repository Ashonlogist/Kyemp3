-- Kyemp3 — Notification preferences, push subscriptions, and admin alert wiring
--
-- Preferences are normalized: one row per (user, category, channel). Categories
-- are grouped for humans (not per-type), channels are email / sms / push.
-- In-app notifications (the bell) are never optional and have no row here.
--
-- Defaults (also mirrored in _shared/notify.ts as the fallback for users who
-- predate this table):
--   payments    email=on  sms=on  push=on   (money events — critical)
--   fulfillment email=on  sms=on  push=on   (ready for pickup / out for delivery)
--   social      email=off sms=off push=off  (high frequency, low importance)
--   account     email=on  sms=off push=on   (verification / role changes)
--
-- Exception: payments->email is treated as non-optional by the dispatch layer
-- (never disabled), because silently losing visibility into a charge or refund
-- is a trust/support problem. It still renders in the UI as a locked-on toggle.

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('payments','fulfillment','social','account')),
  channel text NOT NULL CHECK (channel IN ('email','sms','push')),
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, category, channel)
);

CREATE INDEX IF NOT EXISTS notification_preferences_user_idx
  ON notification_preferences(user_id);

ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notification_preferences_select_own" ON notification_preferences;
CREATE POLICY "notification_preferences_select_own" ON notification_preferences FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "notification_preferences_insert_own" ON notification_preferences;
CREATE POLICY "notification_preferences_insert_own" ON notification_preferences FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "notification_preferences_update_own" ON notification_preferences;
CREATE POLICY "notification_preferences_update_own" ON notification_preferences FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "notification_preferences_delete_own" ON notification_preferences;
CREATE POLICY "notification_preferences_delete_own" ON notification_preferences FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Seed default preferences whenever a profile is created. Existing users get the
-- same defaults lazily in the dispatch fallback / preferences page.
CREATE OR REPLACE FUNCTION seed_notification_preferences()
RETURNS trigger AS $$
BEGIN
  INSERT INTO notification_preferences (user_id, category, channel, enabled)
  VALUES
    (NEW.id, 'payments',    'email', true),
    (NEW.id, 'payments',    'sms',   true),
    (NEW.id, 'payments',    'push',  true),
    (NEW.id, 'fulfillment', 'email', true),
    (NEW.id, 'fulfillment', 'sms',   true),
    (NEW.id, 'fulfillment', 'push',  true),
    (NEW.id, 'social',      'email', false),
    (NEW.id, 'social',      'sms',   false),
    (NEW.id, 'social',      'push',  false),
    (NEW.id, 'account',     'email', true),
    (NEW.id, 'account',     'sms',   false),
    (NEW.id, 'account',     'push',  true)
  ON CONFLICT (user_id, category, channel) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS notification_preferences_seed ON profiles;
CREATE TRIGGER notification_preferences_seed
  AFTER INSERT ON profiles
  FOR EACH ROW EXECUTE FUNCTION seed_notification_preferences();

-- Web Push subscriptions. Only tokenized endpoint data is stored; VAPID keys
-- never touch the client-accessible tables.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  keys_auth text NOT NULL,
  keys_p256dh text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx
  ON push_subscriptions(user_id);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_subscriptions_select_own" ON push_subscriptions;
CREATE POLICY "push_subscriptions_select_own" ON push_subscriptions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "push_subscriptions_insert_own" ON push_subscriptions;
CREATE POLICY "push_subscriptions_insert_own" ON push_subscriptions FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "push_subscriptions_delete_own" ON push_subscriptions;
CREATE POLICY "push_subscriptions_delete_own" ON push_subscriptions FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

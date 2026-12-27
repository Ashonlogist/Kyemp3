-- People who don't want promotions by text. Order updates have their own settings.
CREATE TABLE sms_opt_outs (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Texts admins send to members, and what became of each person's.
CREATE TABLE sms_sends (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('news', 'promo', 'confirm')),
  audience TEXT NOT NULL CHECK (audience IN ('everyone', 'organizers', 'pool', 'people')),
  pool_id TEXT REFERENCES pools(id) ON DELETE SET NULL,
  text TEXT NOT NULL,
  sent_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  sent_by_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX sms_sends_created ON sms_sends (created_at);

CREATE TABLE sms_send_people (
  send_id TEXT NOT NULL REFERENCES sms_sends(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  -- "pending" got no answer in time, and may still arrive. "skipped" changed
  -- their number or opted out before their turn.
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sending', 'sent', 'pending', 'failed', 'skipped')),
  error TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (send_id, user_id)
);
CREATE INDEX sms_send_people_user ON sms_send_people (user_id);
CREATE INDEX sms_send_people_status ON sms_send_people (status);

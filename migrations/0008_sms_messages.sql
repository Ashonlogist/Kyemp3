-- What became of each text, by Zend's id for it. Never the number or the words,
-- because a text can hold a pickup code. A row without a user is a report that
-- came before our own record, or one about a sign-in code.
CREATE TABLE sms_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
  type TEXT,
  pool_id TEXT REFERENCES pools(id) ON DELETE SET NULL,
  contribution_id TEXT REFERENCES pool_contributions(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'delivered', 'failed')),
  error TEXT,
  retried INTEGER NOT NULL DEFAULT 0,
  -- When the last report we used was written, to spot repeats and late ones.
  reported_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX sms_messages_user ON sms_messages (user_id);
CREATE INDEX sms_messages_pool ON sms_messages (pool_id);
CREATE INDEX sms_messages_contribution ON sms_messages (contribution_id);
CREATE INDEX sms_messages_created ON sms_messages (created_at);

-- Who deleted which account, and when. The database writes the row itself, so
-- accounts removed straight from Cloudflare are noted too, just without a name.
CREATE TABLE deleted_accounts (
  user_id TEXT PRIMARY KEY,
  name TEXT,
  -- Only enough to tell two people with the same name apart.
  email_hint TEXT,
  deleted_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  deleted_by_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TRIGGER profiles_note_deletion AFTER DELETE ON profiles BEGIN
  INSERT OR IGNORE INTO deleted_accounts (user_id, name, email_hint)
  VALUES (OLD.id, OLD.display_name, substr(OLD.email, 1, 2) || '***' || substr(OLD.email, instr(OLD.email, '@')));
END;

-- Whether somebody has shown that their email is theirs. phone_verified was here already.
ALTER TABLE profiles ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
-- Google had checked these.
UPDATE profiles SET email_verified = 1 WHERE id IN (SELECT id FROM users WHERE google_id IS NOT NULL);

-- Codes sent to confirm a phone number or email. One live code of each kind a person.
CREATE TABLE confirm_codes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('phone', 'email')),
  code_hash TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind)
);

-- A new number or address has to be confirmed again, whoever changed it.
CREATE TRIGGER profiles_new_phone AFTER UPDATE OF phone ON profiles WHEN NEW.phone IS NOT OLD.phone BEGIN
  UPDATE profiles SET phone_verified = 0 WHERE id = NEW.id;
END;
CREATE TRIGGER profiles_new_email AFTER UPDATE OF email ON profiles WHEN NEW.email IS NOT OLD.email BEGIN
  UPDATE profiles SET email_verified = 0 WHERE id = NEW.id;
END;

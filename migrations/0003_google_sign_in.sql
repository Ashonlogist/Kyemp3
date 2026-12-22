-- Google's own ID for a person. It stays the same if their email changes.
ALTER TABLE users ADD COLUMN google_id TEXT;
CREATE UNIQUE INDEX users_google_idx ON users (google_id);

-- People Google has vouched for who haven't finished: new members who still owe
-- a phone number, and existing ones who still have to prove the account is theirs.
CREATE TABLE google_pending (
  token_hash TEXT PRIMARY KEY,
  google_id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

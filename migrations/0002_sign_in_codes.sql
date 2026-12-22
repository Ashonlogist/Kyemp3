-- Codes texted to people who sign in with their phone. One live code a number.
CREATE TABLE sign_in_codes (
  phone TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL
);

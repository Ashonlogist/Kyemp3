-- Buying from suppliers abroad: cost breakdowns, colours and sizes, product
-- requests, and following an order until it arrives.

ALTER TABLE pools ADD COLUMN options TEXT;
-- How the price was worked out. Only the organizer and staff can read it.
ALTER TABLE pools ADD COLUMN costs TEXT;
ALTER TABLE pool_contributions ADD COLUMN picks TEXT;

CREATE TABLE product_requests (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL,
  -- The link without tracking codes, so one product is only listed once.
  link_key TEXT NOT NULL UNIQUE,
  image_url TEXT,
  -- Set while there's a pool for it.
  pool_id TEXT REFERENCES pools(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE product_request_votes (
  request_id TEXT NOT NULL REFERENCES product_requests(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (request_id, user_id)
);
CREATE INDEX product_request_votes_user_idx ON product_request_votes (user_id);
CREATE VIEW request_stats AS
SELECT request_id, COUNT(*) AS vote_count FROM product_request_votes GROUP BY request_id;

ALTER TABLE pools ADD COLUMN request_id TEXT REFERENCES product_requests(id) ON DELETE SET NULL;

-- A request points at its pool once that's approved, and is open again if it ends.
CREATE TRIGGER pools_answer_request AFTER UPDATE OF status ON pools WHEN NEW.status = 'open' AND NEW.request_id IS NOT NULL BEGIN
  UPDATE product_requests SET pool_id = NEW.id WHERE id = NEW.request_id;
END;
CREATE TRIGGER pools_reopen_request AFTER UPDATE OF status ON pools WHEN NEW.status IN ('cancelled', 'failed_refunded') BEGIN
  UPDATE product_requests SET pool_id = NULL WHERE pool_id = NEW.id;
END;

CREATE TABLE pool_tracking (
  pool_id TEXT NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('ordered', 'shipped', 'at_port', 'ready')),
  note TEXT NOT NULL DEFAULT '',
  expected_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (pool_id, stage)
);

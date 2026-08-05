/*
# Kyemp3 — Social Features & KYC Verification

## Changes

### profiles
- is_verified: boolean, default false
- kyc_status: 'none' | 'pending' | 'verified' | 'rejected', default 'none'
- kyc_data: jsonb (stores KYC document references, selfie, etc.)
- bio: text, nullable
- location: text, nullable
- website: text, nullable
- social_handle: text, nullable
- followers_count: integer, default 0
- following_count: integer, default 0

### follows
- follower_id → profiles.id
- following_id → profiles.id
- unique (follower_id, following_id)

### likes
- user_id → profiles.id
- pool_id → pools.id
- unique (user_id, pool_id)

### chat_rooms
- id: uuid pk
- pool_id → pools.id (nullable, for pool-specific chat)
- created_at

### messages
- id: uuid pk
- chat_room_id → chat_rooms.id
- sender_id → profiles.id
- content: text
- created_at

### dms
- id: uuid pk
- sender_id → profiles.id
- recipient_id → profiles.id
- pool_id → pools.id (nullable, context of the DM)
- content: text
- read: boolean, default false
- created_at

### verification_requests
- id: uuid pk
- user_id → profiles.id
- id_document_url: text (reference to Supabase Storage)
- selfie_url: text (reference to Supabase Storage)
- status: 'pending' | 'approved' | 'rejected', default 'pending'
- admin_notes: text, nullable
- reviewed_at: timestamptz, nullable
- reviewed_by: uuid → profiles.id, nullable
- created_at
*/

-- ============================================================
-- EXTEND PROFILES
-- ============================================================
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='profiles' AND column_name='is_verified'
  ) THEN
    ALTER TABLE profiles
      ADD COLUMN is_verified boolean NOT NULL DEFAULT false,
      ADD COLUMN kyc_status text NOT NULL DEFAULT 'none'
        CHECK (kyc_status IN ('none','pending','verified','rejected')),
      ADD COLUMN kyc_data jsonb DEFAULT '{}',
      ADD COLUMN bio text,
      ADD COLUMN location text,
      ADD COLUMN website text,
      ADD COLUMN social_handle text,
      ADD COLUMN followers_count integer NOT NULL DEFAULT 0,
      ADD COLUMN following_count integer NOT NULL DEFAULT 0;
  END IF;
END $$;

-- ============================================================
-- FOLLOWS
-- ============================================================
CREATE TABLE IF NOT EXISTS follows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  following_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(follower_id, following_id)
);

CREATE INDEX IF NOT EXISTS follows_follower_idx ON follows(follower_id);
CREATE INDEX IF NOT EXISTS follows_following_idx ON follows(following_id);

ALTER TABLE follows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "follows_select_own" ON follows;
CREATE POLICY "follows_select_own" ON follows FOR SELECT
  TO authenticated USING (auth.uid() = follower_id OR auth.uid() = following_id);

DROP POLICY IF EXISTS "follows_insert_own" ON follows;
CREATE POLICY "follows_insert_own" ON follows FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = follower_id);

DROP POLICY IF EXISTS "follows_delete_own" ON follows;
CREATE POLICY "follows_delete_own" ON follows FOR DELETE
  TO authenticated USING (auth.uid() = follower_id);

-- ============================================================
-- LIKES
-- ============================================================
CREATE TABLE IF NOT EXISTS likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_id uuid NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, pool_id)
);

CREATE INDEX IF NOT EXISTS likes_pool_idx ON likes(pool_id);
CREATE INDEX IF NOT EXISTS likes_user_idx ON likes(user_id);

ALTER TABLE likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "likes_select_own" ON likes;
CREATE POLICY "likes_select_own" ON likes FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "likes_insert_own" ON likes;
CREATE POLICY "likes_insert_own" ON likes FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "likes_delete_own" ON likes;
CREATE POLICY "likes_delete_own" ON likes FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ============================================================
-- CHAT ROOMS
-- ============================================================
CREATE TABLE IF NOT EXISTS chat_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid REFERENCES pools(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE chat_rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_rooms_select" ON chat_rooms;
CREATE POLICY "chat_rooms_select" ON chat_rooms FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "chat_rooms_insert" ON chat_rooms;
CREATE POLICY "chat_rooms_insert" ON chat_rooms FOR INSERT
  TO authenticated WITH CHECK (true);

-- ============================================================
-- MESSAGES
-- ============================================================
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_room_id uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS messages_room_idx ON messages(chat_room_id);
CREATE INDEX IF NOT EXISTS messages_sender_idx ON messages(sender_id);

ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "messages_select_room" ON messages;
CREATE POLICY "messages_select_room" ON messages FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "messages_insert_own" ON messages;
CREATE POLICY "messages_insert_own" ON messages FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = sender_id);

DROP POLICY IF EXISTS "messages_delete_own" ON messages;
CREATE POLICY "messages_delete_own" ON messages FOR DELETE
  TO authenticated USING (auth.uid() = sender_id);

-- ============================================================
-- DMS
-- ============================================================
CREATE TABLE IF NOT EXISTS dms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pool_id uuid REFERENCES pools(id) ON DELETE SET NULL,
  content text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dms_recipient_idx ON dms(recipient_id);
CREATE INDEX IF NOT EXISTS dms_sender_idx ON dms(sender_id);
CREATE INDEX IF NOT EXISTS dms_pool_idx ON dms(pool_id);

ALTER TABLE dms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dms_select_own" ON dms;
CREATE POLICY "dms_select_own" ON dms FOR SELECT
  TO authenticated USING (auth.uid() = sender_id OR auth.uid() = recipient_id);

DROP POLICY IF EXISTS "dms_insert_own" ON dms;
CREATE POLICY "dms_insert_own" ON dms FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = sender_id);

DROP POLICY IF EXISTS "dms_update_recipient" ON dms;
CREATE POLICY "dms_update_recipient" ON dms FOR UPDATE
  TO authenticated USING (auth.uid() = recipient_id) WITH CHECK (auth.uid() = recipient_id);

DROP POLICY IF EXISTS "dms_delete_own" ON dms;
CREATE POLICY "dms_delete_own" ON dms FOR DELETE
  TO authenticated USING (auth.uid() = sender_id);

-- ============================================================
-- VERIFICATION REQUESTS
-- ============================================================
CREATE TABLE IF NOT EXISTS verification_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  id_document_url text,
  selfie_url text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  admin_notes text,
  reviewed_by uuid REFERENCES profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS verification_user_idx ON verification_requests(user_id);
CREATE INDEX IF NOT EXISTS verification_status_idx ON verification_requests(status);

ALTER TABLE verification_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "verification_select_own" ON verification_requests;
CREATE POLICY "verification_select_own" ON verification_requests FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "verification_insert_own" ON verification_requests;
CREATE POLICY "verification_insert_own" ON verification_requests FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

-- Admin can read all verification requests
DROP POLICY IF EXISTS "verification_admin_select" ON verification_requests;
CREATE POLICY "verification_admin_select" ON verification_requests FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'));

-- Admin can update verification requests
DROP POLICY IF EXISTS "verification_admin_update" ON verification_requests;
CREATE POLICY "verification_admin_update" ON verification_requests FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'));

-- ============================================================
-- TRIGGER: update followers/following counts
-- ============================================================
CREATE OR REPLACE FUNCTION update_follow_counts()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE profiles SET following_count = following_count + 1 WHERE id = NEW.follower_id;
    UPDATE profiles SET followers_count = followers_count + 1 WHERE id = NEW.following_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE profiles SET following_count = following_count - 1 WHERE id = OLD.follower_id;
    UPDATE profiles SET followers_count = followers_count - 1 WHERE id = OLD.following_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS follows_count_trigger ON follows;
CREATE TRIGGER follows_count_trigger
  AFTER INSERT OR DELETE ON follows
  FOR EACH ROW EXECUTE FUNCTION update_follow_counts();

-- ============================================================
-- TRIGGER: update likes count on pools (via pool_stats or direct)
-- ============================================================
CREATE OR REPLACE FUNCTION update_pool_likes_count()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE pools SET updated_at = now() WHERE id = NEW.pool_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE pools SET updated_at = now() WHERE id = OLD.pool_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS likes_pool_update ON likes;
CREATE TRIGGER likes_pool_update
  AFTER INSERT OR DELETE ON likes
  FOR EACH ROW EXECUTE FUNCTION update_pool_likes_count();
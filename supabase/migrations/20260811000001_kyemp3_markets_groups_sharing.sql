-- ============================================================
-- Kyemp3 — Markets, Groups & Sharing
--
-- New entities:
--   markets, market_products, market_selections, market_payments,
--   market_allocations (order-distribution / packing list)
--   groups, group_members, group_messages
--   share_events (admin audit trail for forwards)
--
-- Changed:
--   pools  + visibility ('private'/'public') + group_id (nullable)
--
-- Security model (consistent with the existing hardening):
--   - money-adjacent tables (market_selections, market_payments,
--     market_allocations) are SERVER-WRITE-ONLY from the client.
--     Clients can only SELECT them; writes go through edge functions.
--   - allocation status (pending/handed_over/shipped/paid) is
--     updatable by the market creator; the computed shipping split
--     (shipping_allocated) is not client-writable.
--
-- NOTE: groups/group_members are created FIRST because pools and
-- markets reference them via FKs and RLS policies.
-- ============================================================

-- ------------------------------------------------------------
-- GROUPS
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  cover_image_url text,
  creator_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS groups_creator_idx ON groups(creator_id);

-- ------------------------------------------------------------
-- GROUP MEMBERS (created before group policies that reference it)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member'
    CHECK (role IN ('owner', 'admin', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS group_members_group_idx ON group_members(group_id);
CREATE INDEX IF NOT EXISTS group_members_user_idx ON group_members(user_id);

ALTER TABLE groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "groups_select_member" ON groups;
CREATE POLICY "groups_select_member" ON groups FOR SELECT
  TO authenticated
  USING (
    creator_id = auth.uid()
    OR EXISTS (SELECT 1 FROM group_members WHERE group_members.group_id = groups.id AND group_members.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "groups_insert_authenticated" ON groups;
CREATE POLICY "groups_insert_authenticated" ON groups FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = creator_id);

DROP POLICY IF EXISTS "groups_update_creator" ON groups;
CREATE POLICY "groups_update_creator" ON groups FOR UPDATE
  TO authenticated USING (auth.uid() = creator_id) WITH CHECK (auth.uid() = creator_id);

DROP POLICY IF EXISTS "groups_delete_creator" ON groups;
CREATE POLICY "groups_delete_creator" ON groups FOR DELETE
  TO authenticated USING (auth.uid() = creator_id);

DROP POLICY IF EXISTS "group_members_select_member" ON group_members;
CREATE POLICY "group_members_select_member" ON group_members FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = group_members.group_id AND gm.user_id = auth.uid()));

-- Owners/admins add members. Self-leave allowed.
DROP POLICY IF EXISTS "group_members_insert_manage" ON group_members;
CREATE POLICY "group_members_insert_manage" ON group_members FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM group_members gm
      WHERE gm.group_id = group_members.group_id
        AND gm.user_id = auth.uid()
        AND gm.role IN ('owner', 'admin')
    )
  );

DROP POLICY IF EXISTS "group_members_delete_self" ON group_members;
CREATE POLICY "group_members_delete_self" ON group_members FOR DELETE
  TO authenticated USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM group_members gm
      WHERE gm.group_id = group_members.group_id
        AND gm.user_id = auth.uid()
        AND gm.role IN ('owner', 'admin')
    )
  );

-- The group creator becomes the owner automatically.
CREATE OR REPLACE FUNCTION seed_group_owner()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO group_members (group_id, user_id, role)
  VALUES (NEW.id, NEW.creator_id, 'owner');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS groups_seed_owner ON groups;
CREATE TRIGGER groups_seed_owner
  AFTER INSERT ON groups
  FOR EACH ROW EXECUTE FUNCTION seed_group_owner();

-- ------------------------------------------------------------
-- POOLS: visibility + optional group scope
-- ------------------------------------------------------------
ALTER TABLE pools ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public'
  CHECK (visibility IN ('private', 'public'));
ALTER TABLE pools ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES groups(id) ON DELETE SET NULL;

-- Replace the blanket read policy with a visibility-aware one.
-- Private pools are visible only to: their organizer, the pool's group
-- members (when created from a group), and admins/staff.
DROP POLICY IF EXISTS "pools_public_read" ON pools;
CREATE POLICY "pools_select_visible" ON pools FOR SELECT
  TO anon, authenticated
  USING (
    pools.visibility = 'public'
    OR organizer_id = auth.uid()
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
    OR (
      pools.group_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM group_members WHERE group_members.group_id = pools.group_id AND group_members.user_id = auth.uid())
    )
  );

-- ------------------------------------------------------------
-- MARKETS
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS markets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  cover_image_url text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'open', 'closed', 'fulfilled', 'cancelled')),
  visibility text NOT NULL DEFAULT 'public'
    CHECK (visibility IN ('private', 'public')),
  group_id uuid REFERENCES groups(id) ON DELETE SET NULL,
  close_at timestamptz,
  shipping_fee_ghs numeric(12,2) NOT NULL DEFAULT 0 CHECK (shipping_fee_ghs >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS markets_status_idx ON markets(status);
CREATE INDEX IF NOT EXISTS markets_creator_idx ON markets(creator_id);
CREATE INDEX IF NOT EXISTS markets_close_at_idx ON markets(close_at);

ALTER TABLE markets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "markets_select_visible" ON markets;
CREATE POLICY "markets_select_visible" ON markets FOR SELECT
  TO anon, authenticated
  USING (
    markets.visibility = 'public'
    OR creator_id = auth.uid()
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
    OR (
      markets.group_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM group_members WHERE group_members.group_id = markets.group_id AND group_members.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "markets_insert_creator" ON markets;
CREATE POLICY "markets_insert_creator" ON markets FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = creator_id);

DROP POLICY IF EXISTS "markets_update_creator" ON markets;
CREATE POLICY "markets_update_creator" ON markets FOR UPDATE
  TO authenticated USING (auth.uid() = creator_id) WITH CHECK (auth.uid() = creator_id);

DROP POLICY IF EXISTS "markets_delete_creator" ON markets;
CREATE POLICY "markets_delete_creator" ON markets FOR DELETE
  TO authenticated USING (auth.uid() = creator_id);

-- ------------------------------------------------------------
-- MARKET PRODUCTS
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS market_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
  name text NOT NULL,
  image_url text,
  unit_price numeric(12,2) NOT NULL CHECK (unit_price > 0),
  supplier text NOT NULL DEFAULT '',
  source_url text,
  max_quantity integer CHECK (max_quantity IS NULL OR max_quantity > 0),
  min_quantity integer CHECK (min_quantity IS NULL OR min_quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS market_products_market_idx ON market_products(market_id);

ALTER TABLE market_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "market_products_select_visible" ON market_products;
CREATE POLICY "market_products_select_visible" ON market_products FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM markets m
      WHERE m.id = market_products.market_id
        AND (
          m.visibility = 'public'
          OR m.creator_id = auth.uid()
          OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
          OR (
            m.group_id IS NOT NULL
            AND EXISTS (SELECT 1 FROM group_members WHERE group_members.group_id = m.group_id AND group_members.user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS "market_products_write_creator" ON market_products;
CREATE POLICY "market_products_write_creator" ON market_products FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM markets WHERE markets.id = market_products.market_id AND markets.creator_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM markets WHERE markets.id = market_products.market_id AND markets.creator_id = auth.uid()));

-- ------------------------------------------------------------
-- MARKET SELECTIONS (escrow rows — server-write-only)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS market_selections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
  market_product_id uuid NOT NULL REFERENCES market_products(id) ON DELETE CASCADE,
  buyer_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'paid', 'refunded', 'cancelled')),
  paystack_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (market_id, market_product_id, buyer_id)
);

CREATE INDEX IF NOT EXISTS market_selections_market_idx ON market_selections(market_id);
CREATE INDEX IF NOT EXISTS market_selections_buyer_idx ON market_selections(buyer_id);
CREATE INDEX IF NOT EXISTS market_selections_ref_idx ON market_selections(paystack_reference);

ALTER TABLE market_selections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "market_selections_select" ON market_selections;
CREATE POLICY "market_selections_select" ON market_selections FOR SELECT
  TO authenticated
  USING (
    buyer_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM markets WHERE markets.id = market_selections.market_id AND markets.creator_id = auth.uid()
    )
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
  );

-- No INSERT/UPDATE/DELETE for clients: handled by edge functions (service role).
REVOKE INSERT, UPDATE, DELETE ON market_selections FROM anon, authenticated;

-- ------------------------------------------------------------
-- MARKET PAYMENTS (immutable event log — server-write-only)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS market_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL,
  paystack_reference text UNIQUE NOT NULL,
  paystack_status text NOT NULL,
  channel text,
  metadata jsonb DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS market_payments_market_idx ON market_payments(market_id);
CREATE INDEX IF NOT EXISTS market_payments_user_idx ON market_payments(user_id);
CREATE INDEX IF NOT EXISTS market_payments_ref_idx ON market_payments(paystack_reference);

ALTER TABLE market_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "market_payments_select_own" ON market_payments;
CREATE POLICY "market_payments_select_own" ON market_payments FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON market_payments FROM anon, authenticated;

-- ------------------------------------------------------------
-- MARKET ALLOCATIONS (order-distribution / packing list)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS market_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_selection_id uuid NOT NULL REFERENCES market_selections(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'handed_over', 'shipped', 'paid')),
  shipping_allocated numeric(12,2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (market_selection_id)
);

CREATE INDEX IF NOT EXISTS market_allocations_selection_idx ON market_allocations(market_selection_id);

ALTER TABLE market_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "market_allocations_select" ON market_allocations;
CREATE POLICY "market_allocations_select" ON market_allocations FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM market_selections ms
      WHERE ms.id = market_allocations.market_selection_id
        AND (
          ms.buyer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM markets WHERE markets.id = ms.market_id AND markets.creator_id = auth.uid())
        )
    )
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
  );

-- Creator tracks distribution status; the computed shipping split is not
-- client-writable (written by the close-market edge function).
DROP POLICY IF EXISTS "market_allocations_update_creator" ON market_allocations;
CREATE POLICY "market_allocations_update_creator" ON market_allocations FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM market_selections ms
      JOIN markets m ON m.id = ms.market_id
      WHERE ms.id = market_allocations.market_selection_id AND m.creator_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM market_selections ms
      JOIN markets m ON m.id = ms.market_id
      WHERE ms.id = market_allocations.market_selection_id AND m.creator_id = auth.uid()
    )
  );

REVOKE INSERT, DELETE ON market_allocations FROM anon, authenticated;
REVOKE UPDATE (shipping_allocated) ON market_allocations FROM anon, authenticated;

-- ------------------------------------------------------------
-- MARKET STATS (view)
-- ------------------------------------------------------------
CREATE OR REPLACE VIEW market_stats AS
SELECT
  market_id,
  COUNT(DISTINCT buyer_id) FILTER (WHERE status IN ('confirmed', 'paid')) AS buyer_count,
  COUNT(*) FILTER (WHERE status IN ('confirmed', 'paid')) AS selection_count,
  COALESCE(SUM(amount) FILTER (WHERE status IN ('confirmed', 'paid')), 0) AS total_raised
FROM market_selections
GROUP BY market_id;

-- ------------------------------------------------------------
-- GROUP MESSAGES
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content text NOT NULL DEFAULT '',
  message_type text NOT NULL DEFAULT 'text'
    CHECK (message_type IN ('text', 'pool_share', 'market_share')),
  reference_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS group_messages_group_idx ON group_messages(group_id, created_at);

ALTER TABLE group_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_messages_select_member" ON group_messages;
CREATE POLICY "group_messages_select_member" ON group_messages FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM group_members WHERE group_members.group_id = group_messages.group_id AND group_members.user_id = auth.uid()));

DROP POLICY IF EXISTS "group_messages_insert_member" ON group_messages;
CREATE POLICY "group_messages_insert_member" ON group_messages FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = sender_id
    AND EXISTS (SELECT 1 FROM group_members WHERE group_members.group_id = group_messages.group_id AND group_members.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "group_messages_delete_sender" ON group_messages;
CREATE POLICY "group_messages_delete_sender" ON group_messages FOR DELETE
  TO authenticated USING (
    auth.uid() = sender_id
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
  );

-- ------------------------------------------------------------
-- SHARE EVENTS (audit trail)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS share_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id uuid REFERENCES pools(id) ON DELETE SET NULL,
  market_id uuid REFERENCES markets(id) ON DELETE SET NULL,
  shared_by_user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  destination_type text NOT NULL CHECK (destination_type IN ('dm', 'group', 'external_social')),
  destination_id uuid,
  platform text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS share_events_user_idx ON share_events(shared_by_user_id);
CREATE INDEX IF NOT EXISTS share_events_created_idx ON share_events(created_at);

ALTER TABLE share_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "share_events_insert_own" ON share_events;
CREATE POLICY "share_events_insert_own" ON share_events FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = shared_by_user_id);

-- Sharer can see their own; admins/staff see everything (audit log).
DROP POLICY IF EXISTS "share_events_select" ON share_events;
CREATE POLICY "share_events_select" ON share_events FOR SELECT
  TO authenticated USING (
    shared_by_user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
  );

-- ------------------------------------------------------------
-- MARKET REFUND EVENTS (audit trail for market-order refunds)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS market_refund_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_selection_id uuid NOT NULL REFERENCES market_selections(id) ON DELETE CASCADE,
  market_id uuid NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL,
  paystack_refund_id text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processed', 'failed')),
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS market_refund_events_selection_idx ON market_refund_events(market_selection_id);
CREATE INDEX IF NOT EXISTS market_refund_events_refund_idx ON market_refund_events(paystack_refund_id);

ALTER TABLE market_refund_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "market_refund_events_select" ON market_refund_events;
CREATE POLICY "market_refund_events_select" ON market_refund_events FOR SELECT
  TO authenticated USING (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin', 'staff'))
  );

REVOKE INSERT, UPDATE, DELETE ON market_refund_events FROM anon, authenticated;

-- ------------------------------------------------------------
-- updated_at triggers
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION kyemp3_touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS markets_updated_at ON markets;
CREATE TRIGGER markets_updated_at BEFORE UPDATE ON markets
  FOR EACH ROW EXECUTE FUNCTION kyemp3_touch_updated_at();

DROP TRIGGER IF EXISTS market_selections_updated_at ON market_selections;
CREATE TRIGGER market_selections_updated_at BEFORE UPDATE ON market_selections
  FOR EACH ROW EXECUTE FUNCTION kyemp3_touch_updated_at();

DROP TRIGGER IF EXISTS market_allocations_updated_at ON market_allocations;
CREATE TRIGGER market_allocations_updated_at BEFORE UPDATE ON market_allocations
  FOR EACH ROW EXECUTE FUNCTION kyemp3_touch_updated_at();

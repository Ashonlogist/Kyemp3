/*
# Kyemp3 — Add fulfillment tracking and payment polling support

## Changes

### pool_contributions
- fulfillment_status: per-participant delivery state (null → ready_pickup → out_for_delivery → delivered)
- paystack_access_code: stored for MoMo polling (Paystack standard charge returns an access_code)

### pools
- confirmed_at: timestamp when pool filled and locked
- purchased_at: timestamp when organizer confirmed purchase
- fulfilled_at: timestamp when all items distributed

### notifications helper function
- create_notification(): inserts a notification row for a user
*/

-- Add fulfillment_status to contributions
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pool_contributions' AND column_name='fulfillment_status'
  ) THEN
    ALTER TABLE pool_contributions
      ADD COLUMN fulfillment_status text
        CHECK (fulfillment_status IN ('ready_pickup','out_for_delivery','delivered'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pool_contributions' AND column_name='paystack_access_code'
  ) THEN
    ALTER TABLE pool_contributions ADD COLUMN paystack_access_code text;
  END IF;
END $$;

-- Add timestamps to pools
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pools' AND column_name='confirmed_at'
  ) THEN
    ALTER TABLE pools ADD COLUMN confirmed_at timestamptz;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pools' AND column_name='purchased_at'
  ) THEN
    ALTER TABLE pools ADD COLUMN purchased_at timestamptz;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='pools' AND column_name='fulfilled_at'
  ) THEN
    ALTER TABLE pools ADD COLUMN fulfilled_at timestamptz;
  END IF;
END $$;

-- Helper: create_notification function for edge functions to call
CREATE OR REPLACE FUNCTION create_notification(
  p_user_id uuid,
  p_title text,
  p_body text,
  p_type text DEFAULT 'info',
  p_pool_id uuid DEFAULT NULL
) RETURNS void AS $$
BEGIN
  INSERT INTO notifications (user_id, title, body, type, pool_id)
  VALUES (p_user_id, p_title, p_body, p_type, p_pool_id);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

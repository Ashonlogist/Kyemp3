-- 3% transaction fee, paid by the buyer on top of the price.
--
-- `amount` stays the price alone: pool progress, escrow totals and organizer
-- payouts all read it, and none of them should include the fee. The fee has
-- its own column so refunds can return both. Existing orders paid no fee,
-- which the default of 0 records correctly.

ALTER TABLE pool_contributions
  ADD COLUMN IF NOT EXISTS fee_ghs numeric(12,2) NOT NULL DEFAULT 0 CHECK (fee_ghs >= 0);

ALTER TABLE market_selections
  ADD COLUMN IF NOT EXISTS fee_ghs numeric(12,2) NOT NULL DEFAULT 0 CHECK (fee_ghs >= 0);

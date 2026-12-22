-- Paystack's own charges, so they are never paid out of the platform's 3%.
--
-- processing_fee_ghs: what Paystack takes from a payment. The buyer pays it on
-- top of the price and fee, and Paystack doesn't return it on refunds.
-- transfer_fee_ghs: what Paystack takes to send a payout. It comes out of the
-- organizer's payout, so amount_ghs is what they actually receive.

ALTER TABLE pool_contributions
  ADD COLUMN IF NOT EXISTS processing_fee_ghs numeric(12,2) NOT NULL DEFAULT 0 CHECK (processing_fee_ghs >= 0);

ALTER TABLE market_selections
  ADD COLUMN IF NOT EXISTS processing_fee_ghs numeric(12,2) NOT NULL DEFAULT 0 CHECK (processing_fee_ghs >= 0);

ALTER TABLE payout_transfers
  ADD COLUMN IF NOT EXISTS transfer_fee_ghs numeric(12,2) NOT NULL DEFAULT 0 CHECK (transfer_fee_ghs >= 0);

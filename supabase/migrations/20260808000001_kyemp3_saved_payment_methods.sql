-- Saved payment methods (3a: member saved cards for faster checkout).
--
-- Stores ONLY Paystack tokenization data and masked display fields — never a
-- full card number or CVV. The real authorization code is Paystack's token;
-- rows are written by the webhook (service role) after an opted-in card
-- charge, and deleted by the kyemp3-card-remove edge function which also calls
-- Paystack's deactivate-authorization endpoint first.
--
-- RLS: a user can only see their OWN saved payment methods. There is no
-- client INSERT/UPDATE/DELETE policy on purpose — saving happens only from the
-- webhook and removal only through the edge function (so the authorization is
-- always deactivated at Paystack before the row disappears).

CREATE TABLE IF NOT EXISTS saved_payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  paystack_authorization_code text NOT NULL UNIQUE,
  last4 text NOT NULL,
  card_type text,
  brand text,
  bank text,
  exp_month text,
  exp_year text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, paystack_authorization_code)
);

CREATE INDEX IF NOT EXISTS saved_payment_methods_user_idx ON saved_payment_methods(user_id);

ALTER TABLE saved_payment_methods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "saved_payment_methods_select_own" ON saved_payment_methods;
CREATE POLICY "saved_payment_methods_select_own" ON saved_payment_methods FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

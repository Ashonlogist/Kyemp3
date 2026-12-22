-- Any investment pools, the people in them and what they paid. Only reads.
-- Run: npx wrangler d1 execute kyemp3 --remote --file scripts/investment-pools-report.sql --json
-- or paste it into the D1 console in Cloudflare. The result has names, emails
-- and phone numbers in it, so don't share it.
--
-- One row per order (plus one for a pool nobody joined). No rows means there
-- are no investment pools. For service pools too, use: pool_type <> 'product'
SELECT
  p.id AS pool_id,
  p.pool_type,
  p.title AS pool,
  p.status AS pool_status,
  p.created_at AS pool_created,
  p.deadline,
  p.instrument_name,
  p.total_amount_needed,
  organizer.display_name AS organizer,
  organizer.email AS organizer_email,
  c.id AS order_id,
  person.display_name AS person,
  person.email AS person_email,
  person.phone AS person_phone,
  c.units,
  c.amount AS price_ghs,
  c.status AS order_status,
  c.created_at AS ordered_at,
  c.paystack_reference AS order_reference,
  (SELECT COUNT(*) FROM payments y WHERE y.contribution_id = c.id) AS payments_received,
  (SELECT COALESCE(SUM(y.amount), 0) FROM payments y WHERE y.contribution_id = c.id) AS paid_ghs,
  (SELECT group_concat(y.paystack_reference || ' (' || y.paystack_status || ', GHS ' || y.amount || ', ' || y.created_at || ')', '; ')
     FROM payments y WHERE y.contribution_id = c.id) AS payment_details,
  (SELECT group_concat(r.status || ' GHS ' || r.amount, '; ') FROM refund_events r WHERE r.contribution_id = c.id) AS refunds,
  (SELECT group_concat(t.status || ' GHS ' || t.amount_ghs, '; ') FROM payout_transfers t WHERE t.pool_id = p.id) AS paid_out_to_organizer
FROM pools p
LEFT JOIN profiles organizer ON organizer.id = p.organizer_id
LEFT JOIN pool_contributions c ON c.pool_id = p.id
LEFT JOIN profiles person ON person.id = c.user_id
WHERE p.pool_type = 'investment'
ORDER BY p.created_at, c.created_at;

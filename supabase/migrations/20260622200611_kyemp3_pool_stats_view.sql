/*
# Kyemp3 — Add pool_stats view for easy pool progress tracking

## Changes
- Create pool_stats view that aggregates confirmed contribution data per pool:
  - participant_count: distinct confirmed participants
  - contribution_count: total units committed (sum of units)
  - total_raised: total GHS raised from confirmed contributions
- This view can be joined in queries to show accurate progress bars

## Usage
SELECT p.*, ps.participant_count, ps.contribution_count, ps.total_raised
FROM pools p
LEFT JOIN pool_stats ps ON p.id = ps.pool_id
*/

CREATE OR REPLACE VIEW pool_stats AS
SELECT
  pool_id,
  COUNT(DISTINCT user_id)::integer AS participant_count,
  COALESCE(SUM(units), 0)::integer AS contribution_count,
  COALESCE(SUM(amount), 0)::numeric AS total_raised
FROM pool_contributions
WHERE status = 'confirmed'
GROUP BY pool_id;

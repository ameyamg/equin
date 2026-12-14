-- Custom SQL migration file, put your code below! --
-- migration: 20261214_155830__move_places_usage_to_billing_counts --
-- Places' per-SKU counts move from google_maps_usage into billing_counts, as
-- the google-maps-places service's client-counted quotas
-- (`google-maps-places.<sku>@<YYYY-MM>`, the same Pacific-time month key).
-- Google's IDs-only SKUs are free calls now, never counted: their rows go.
--
-- A MOVE, not a copy, so it can run twice (boot, then again before the
-- deferred contract drops the table): what it moves is deleted, so the re-run
-- moves only what the draining backend counted since — added, never twice.
WITH moved AS (
  DELETE FROM google_maps_usage
  RETURNING month, sku, calls, last_called_at
)
INSERT INTO billing_counts (count_key, meter, period_key, units, last_counted_at)
SELECT
  'google-maps-places.' || sku || '@' || month,
  'google-maps-places.' || sku,
  month,
  calls,
  last_called_at
FROM moved
WHERE sku NOT IN ('place-details-ids', 'text-search-ids') AND calls > 0
ON CONFLICT (count_key) DO UPDATE SET
  units = billing_counts.units + excluded.units,
  last_counted_at = greatest(billing_counts.last_counted_at, excluded.last_counted_at);

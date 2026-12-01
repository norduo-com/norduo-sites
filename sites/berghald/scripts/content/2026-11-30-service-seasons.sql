-- One-off: Þjónusta's Árstíðir needs at least one season (#35), so services saved before it
-- would fail their next save. Each one without seasons gets all four ("Allt árið"):
--   wrangler d1 execute berghald --remote --file scripts/content/2026-11-30-service-seasons.sql
--   wrangler d1 execute berghald-preview --remote --env preview --file scripts/content/2026-11-30-service-seasons.sql
-- Running it twice changes nothing.

UPDATE documents
SET data = json_set(data, '$.seasons', json('["winter","spring","summer","autumn"]'))
WHERE type = 'services'
  AND (json_type(data, '$.seasons') IS NULL OR json_array_length(data, '$.seasons') = 0);

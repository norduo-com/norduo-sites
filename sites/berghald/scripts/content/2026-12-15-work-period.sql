-- One-off rewrite of stored content for Verktími as a month-and-year range (#189), run right
-- after deploying it (docs/architecture.md §2, "The config only adds"). Until it runs, project
-- pages leave the period out, and saving a project in Vefstjórn drops its old year, so leave
-- projects unsaved in between:
--   wrangler d1 execute berghald --remote --file scripts/content/2026-12-15-work-period.sql
--   wrangler d1 execute berghald-preview --remote --env preview --file scripts/content/2026-12-15-work-period.sql
-- Running it twice changes nothing.
--
-- A project had a workPeriod of two month numbers ({"from": 5, "to": 8}) and a separate year.
-- Now workPeriod holds both ends as `yyyy-mm` and the year field is gone:
--   - months and a year: {"from": "2025-05", "to": "2025-08"}; an end before the start
--     month (November to February) ends in the next year
--   - a year alone: the whole year, January to December, for the editor to narrow down
--   - months without a year can't be dated, so they are dropped: check first with
--       select slug, json_extract(data, '$.workPeriod') from documents
--       where type = 'projects' and json_type(data, '$.workPeriod.from') = 'integer'
--         and json_type(data, '$.year') is null;

UPDATE documents
SET data = json_remove(
  CASE
    WHEN json_type(data, '$.workPeriod.from') = 'integer'
      AND json_type(data, '$.workPeriod.to') = 'integer'
      AND json_type(data, '$.year') = 'integer'
    THEN json_set(
      data,
      '$.workPeriod',
      json_object(
        'from', printf('%04d-%02d', json_extract(data, '$.year'), json_extract(data, '$.workPeriod.from')),
        'to', printf(
          '%04d-%02d',
          json_extract(data, '$.year')
            + (json_extract(data, '$.workPeriod.to') < json_extract(data, '$.workPeriod.from')),
          json_extract(data, '$.workPeriod.to')
        )
      )
    )
    WHEN (json_type(data, '$.workPeriod') IS NULL OR json_type(data, '$.workPeriod') = 'null')
      AND json_type(data, '$.year') = 'integer'
    THEN json_set(
      data,
      '$.workPeriod',
      json_object(
        'from', printf('%04d-01', json_extract(data, '$.year')),
        'to', printf('%04d-12', json_extract(data, '$.year'))
      )
    )
    WHEN json_type(data, '$.workPeriod.from') = 'integer'
    THEN json_remove(data, '$.workPeriod')
    ELSE data
  END,
  '$.year'
)
WHERE type = 'projects'
  AND (json_type(data, '$.year') IS NOT NULL OR json_type(data, '$.workPeriod.from') = 'integer');

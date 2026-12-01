-- One-off rewrite of stored content for the content model (#35), run before deploying it
-- (docs/architecture.md §2, "The config only adds"):
--   wrangler d1 execute berghald --remote --file scripts/content/2026-11-30-content-model.sql
--   wrangler d1 execute berghald-preview --remote --env preview --file scripts/content/2026-11-30-content-model.sql
-- Running it twice changes nothing.

-- Þjónusta: summary and body are replaced by homeText and description, which editors fill in.
UPDATE documents
SET data = json_remove(data, '$.summary', '$.body'),
    translations = CASE
      WHEN translations IS NULL THEN NULL
      ELSE json_remove(translations, '$.summary', '$.body')
    END
WHERE type = 'services'
  AND (json_type(data, '$.summary') IS NOT NULL OR json_type(data, '$.body') IS NOT NULL);

-- Stillingar: "Senda fyrirspurnir á" was one text, now a list of emails. A single address
-- becomes the first item; anything else is dropped for the editor to enter again.
UPDATE documents
SET data = CASE
    WHEN trim(json_extract(data, '$.enquiriesTo')) LIKE '%_@_%.__%'
      AND instr(trim(json_extract(data, '$.enquiriesTo')), ' ') = 0
      AND instr(json_extract(data, '$.enquiriesTo'), ',') = 0
    THEN json_set(
      data,
      '$.enquiriesTo',
      json_array(json_object('email', trim(json_extract(data, '$.enquiriesTo'))))
    )
    ELSE json_remove(data, '$.enquiriesTo')
  END
WHERE type = 'settings'
  AND json_type(data, '$.enquiriesTo') = 'text';

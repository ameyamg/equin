-- Custom SQL migration file, put your code below! --
-- migration: 20261210_003918__image_gen_aspect_ratios --
-- Image sizes moved from three presets to aspect ratios. Each stored preset
-- becomes the ratio its model really made: square 1:1; landscape / portrait
-- 16:9 / 9:16 on Google's models, 3:2 / 2:3 on every other provider's
-- (Runware's and the fake's). Idempotent: only rows still holding a preset.
UPDATE image_gen_requests
SET settings = jsonb_set(
  settings,
  '{size}',
  to_jsonb(CASE settings->>'size'
    WHEN 'square' THEN '1:1'
    WHEN 'landscape' THEN CASE WHEN provider = 'google' THEN '16:9' ELSE '3:2' END
    WHEN 'portrait' THEN CASE WHEN provider = 'google' THEN '9:16' ELSE '2:3' END
  END)
)
WHERE settings->>'size' IN ('square', 'landscape', 'portrait');

UPDATE image_gen_images
SET settings = jsonb_set(
  settings,
  '{size}',
  to_jsonb(CASE settings->>'size'
    WHEN 'square' THEN '1:1'
    WHEN 'landscape' THEN CASE WHEN provider = 'google' THEN '16:9' ELSE '3:2' END
    WHEN 'portrait' THEN CASE WHEN provider = 'google' THEN '9:16' ELSE '2:3' END
  END)
)
WHERE settings->>'size' IN ('square', 'landscape', 'portrait');

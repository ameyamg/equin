-- Custom SQL migration file, put your code below! --
-- migration: 20261219_104138__backfill_deploy_server_box_enrolled --
-- Servers `./equin box enroll` registered before it recorded enrollment
-- (commit fa7b7eb4b7 to this one): enroll is the only writer of a successful
-- health row with no checked key on a server holding no deploy key ("Verify
-- connection" stamps the deploy key it dialed with, and refuses with none).
-- Its check time is when the enrollment finished. Bounded to after enroll
-- landed (2026-12-18): a row from before the derived ssh_public_key existed
-- could also carry a null checked key, and is not an enrollment.
UPDATE "deploy_servers" AS s
SET "box_enrolled_at" = h."checked_at"
FROM "deploy_servers_ext_health" AS h
WHERE h."parent_id" = s."id"
  AND s."box_enrolled_at" IS NULL
  AND s."ssh_public_key" IS NULL
  AND h."ok"
  AND h."checked_public_key" IS NULL
  AND h."checked_at" >= TIMESTAMPTZ '2026-12-18 00:00:00+00';

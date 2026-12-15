-- singularity:snapshot id=b80738d0-73e4-42a2-8767-7f8c0951ee61 parents=96aa5c7f-2c24-4b93-98e9-7ea2928c8405
-- singularity:supersedes 1dfdbdd8
-- singularity:supersedes 1dfdbdd8 <- 30d78ce2
-- singularity:phase expand
ALTER TABLE "jukebox_videos" ADD COLUMN "title" text;
ALTER TABLE "jukebox_videos" ADD COLUMN "channel" text;
-- singularity:phase contract
-- singularity:claims
-- 20261214_192148__jukebox_queue_source

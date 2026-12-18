-- singularity:snapshot id=ab5f0f3c-b76c-4c24-9147-739cb9e0696b parents=abe8ddd8-af70-447c-8d13-d116804a050f
-- singularity:supersedes 3509122c
-- singularity:phase expand
CREATE TABLE "jukebox_video_searches" (
	"key" text PRIMARY KEY NOT NULL,
	"search" text NOT NULL,
	"artist" text NOT NULL,
	"title" text NOT NULL,
	"status" text NOT NULL,
	"matches" jsonb,
	"error" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone
);
ALTER TABLE "jukebox_songs" ADD COLUMN "replaced_url" text;
ALTER TABLE "jukebox_songs" ADD COLUMN "video_replaced_at" timestamp with time zone;
-- singularity:phase contract
-- singularity:claims

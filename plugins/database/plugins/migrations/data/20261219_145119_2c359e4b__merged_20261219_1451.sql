-- singularity:snapshot id=bd9aa6d1-c084-42a1-a563-744196f4e5a5 parents=88869712-8c2c-4bba-b870-3d6bd5f098cb
-- singularity:supersedes 3d33d8e2 2fcca61f
-- singularity:phase expand
CREATE TABLE "jukebox_videoLinked_triggers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_name" text NOT NULL,
	"job_with" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"one_shot" boolean DEFAULT true NOT NULL,
	"declared" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "jukebox_video_searches" ADD COLUMN "length_sec" integer;
ALTER TABLE "jukebox_videos" ADD COLUMN "length_ms" integer;
ALTER TABLE "jukebox_videos" ADD COLUMN "length_checked_at" timestamp with time zone;
ALTER TABLE "jukebox_videos" ADD COLUMN "length_retry_after" timestamp with time zone;
-- singularity:phase contract
-- singularity:claims

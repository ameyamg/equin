-- singularity:snapshot id=538b79ce-1765-42d3-ba08-9628b5fd3867 parents=18b97a24-18c2-4225-bd64-5603fe826351
-- singularity:supersedes 9b355bbb
-- singularity:supersedes 9b355bbb <- e30234ee
-- singularity:phase expand
CREATE TABLE "jukebox_videos" (
	"video_id" text PRIMARY KEY NOT NULL,
	"status" text,
	"player_status" text,
	"player_code" integer,
	"player_checked_at" timestamp with time zone,
	"oembed_status" text,
	"oembed_code" integer,
	"oembed_checked_at" timestamp with time zone
);
-- singularity:phase contract
-- singularity:claims

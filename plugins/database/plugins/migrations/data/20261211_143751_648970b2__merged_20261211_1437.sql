-- singularity:snapshot id=b1ed3ced-744f-4dbc-91fe-5b854937d4ff parents=b5edabf0-085f-48aa-a6ff-b9af53f76eb7
-- singularity:supersedes 43bfa2f3
-- singularity:supersedes 43bfa2f3 <- edd3a7c5
-- singularity:phase expand
CREATE TABLE "jukebox_playback" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"queue" jsonb NOT NULL,
	"active" jsonb,
	"revision" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jukebox_playback_one_row" CHECK ("jukebox_playback"."singleton")
);
-- singularity:phase contract
-- singularity:claims

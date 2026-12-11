-- singularity:snapshot id=fa7f8aac-2b10-480d-9ed3-b228cac5f654 parents=f5571127-3ea3-429e-93c9-5023e4ff6bd8
-- singularity:supersedes afc5272e
-- singularity:phase expand
CREATE TABLE "jukebox_artists" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "jukebox_songs" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"youtube_id" text,
	"source" text NOT NULL,
	"artist_id" text,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"primary_tag_id" text GENERATED ALWAYS AS ((tags ->> 0)) STORED,
	"inbox" boolean DEFAULT false NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "jukebox_tags" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"parent_id" text,
	"color" text,
	"child_colors" text,
	"icon" text,
	"rank" "rank_text" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX "jukebox_songs_added_at_idx" ON "jukebox_songs" USING btree ("added_at");
CREATE INDEX "jukebox_songs_artist_id_idx" ON "jukebox_songs" USING btree ("artist_id");
CREATE INDEX "jukebox_songs_primary_tag_id_idx" ON "jukebox_songs" USING btree ("primary_tag_id");
CREATE INDEX "jukebox_tags_parent_rank_idx" ON "jukebox_tags" USING btree ("parent_id","rank");
-- singularity:phase contract
CREATE UNIQUE INDEX "jukebox_artists_name_key_idx" ON "jukebox_artists" USING btree ("name_key");
CREATE UNIQUE INDEX "jukebox_songs_url_idx" ON "jukebox_songs" USING btree ("url");
-- singularity:claims

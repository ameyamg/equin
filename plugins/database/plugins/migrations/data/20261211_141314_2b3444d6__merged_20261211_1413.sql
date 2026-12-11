-- singularity:snapshot id=b5edabf0-085f-48aa-a6ff-b9af53f76eb7 parents=b4db0748-c27c-4a2e-a78c-21296fb8e11d
-- singularity:supersedes dd8bff1f
-- singularity:supersedes dd8bff1f <- 659ae6df
-- singularity:phase expand
CREATE TABLE "jukebox_listens" (
	"id" text PRIMARY KEY NOT NULL,
	"song_id" text NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX "jukebox_listens_song_id_idx" ON "jukebox_listens" USING btree ("song_id");
-- singularity:phase contract
ALTER TABLE "jukebox_listens" ADD CONSTRAINT "jukebox_listens_song_id_jukebox_songs_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."jukebox_songs"("id") ON DELETE cascade ON UPDATE cascade;
-- singularity:claims

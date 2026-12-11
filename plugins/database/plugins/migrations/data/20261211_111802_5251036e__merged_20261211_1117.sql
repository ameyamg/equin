-- singularity:snapshot id=d37dbfbd-b7c9-4928-8113-7c7cebf058f1 parents=5ed235d0-5e88-432d-9d9f-7a37d0a61f99
-- singularity:supersedes 1161f528
-- singularity:phase expand
CREATE TABLE "flashcards_presets" (
	"id" text PRIMARY KEY NOT NULL,
	"deck_id" text NOT NULL,
	"name" text NOT NULL,
	"node_ids" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
-- singularity:phase contract
ALTER TABLE "flashcards_presets" ADD CONSTRAINT "flashcards_presets_deck_id_flashcards_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."flashcards_decks"("id") ON DELETE cascade ON UPDATE cascade;
CREATE UNIQUE INDEX "flashcards_presets_deck_name_idx" ON "flashcards_presets" USING btree ("deck_id","name");
-- singularity:claims

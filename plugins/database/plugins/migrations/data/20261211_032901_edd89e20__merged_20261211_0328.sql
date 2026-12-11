-- singularity:snapshot id=f5571127-3ea3-429e-93c9-5023e4ff6bd8 parents=4a773e9a-74c1-46fa-aab7-ad9b83333026
-- singularity:supersedes d89ac81e
-- singularity:phase expand
CREATE TABLE "flashcards_generations" (
	"node_id" text PRIMARY KEY NOT NULL,
	"deck_id" text NOT NULL,
	"state" text NOT NULL,
	"added" integer DEFAULT 0 NOT NULL,
	"refused" integer DEFAULT 0 NOT NULL,
	"message" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX "flashcards_generations_deck_idx" ON "flashcards_generations" USING btree ("deck_id");
-- singularity:phase contract
ALTER TABLE "flashcards_generations" ADD CONSTRAINT "flashcards_generations_node_id_flashcards_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."flashcards_nodes"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "flashcards_generations" ADD CONSTRAINT "flashcards_generations_deck_id_flashcards_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."flashcards_decks"("id") ON DELETE cascade ON UPDATE no action;
-- singularity:claims

-- singularity:snapshot id=b2b551a1-3cd1-4ca1-a57a-8790409e9775 parents=de096cb2-6e12-45e6-b3f1-40d0980d98df
-- singularity:supersedes 5e933d5b
-- singularity:phase expand
CREATE TABLE "flashcards_cards" (
	"id" text PRIMARY KEY NOT NULL,
	"deck_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"derived" jsonb,
	"origin" text DEFAULT 'authored' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "flashcards_decks" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"picked_node_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"show_faces" jsonb NOT NULL,
	"recall_faces" jsonb NOT NULL,
	"round_size" integer DEFAULT 10 NOT NULL,
	"last_mode" text DEFAULT 'mix' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "flashcards_nodes" (
	"id" text PRIMARY KEY NOT NULL,
	"deck_id" text NOT NULL,
	"parent_id" text,
	"title" text NOT NULL,
	"rank" "rank_text" NOT NULL,
	"example" text,
	"notes" text
);
CREATE TABLE "flashcards_placements" (
	"card_id" text NOT NULL,
	"node_id" text NOT NULL,
	"deck_id" text NOT NULL,
	"rank" "rank_text" NOT NULL,
	CONSTRAINT "flashcards_placements_card_id_node_id_pk" PRIMARY KEY("card_id","node_id")
);
CREATE INDEX "flashcards_cards_deck_idx" ON "flashcards_cards" USING btree ("deck_id","created_at");
CREATE INDEX "flashcards_nodes_deck_idx" ON "flashcards_nodes" USING btree ("deck_id","rank");
CREATE INDEX "flashcards_nodes_parent_idx" ON "flashcards_nodes" USING btree ("parent_id");
CREATE INDEX "flashcards_placements_deck_idx" ON "flashcards_placements" USING btree ("deck_id","rank");
CREATE INDEX "flashcards_placements_node_idx" ON "flashcards_placements" USING btree ("node_id","rank");
-- singularity:phase contract
ALTER TABLE "flashcards_cards" ADD CONSTRAINT "flashcards_cards_deck_id_flashcards_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."flashcards_decks"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "flashcards_nodes" ADD CONSTRAINT "flashcards_nodes_deck_id_flashcards_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."flashcards_decks"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "flashcards_nodes" ADD CONSTRAINT "flashcards_nodes_parent_id_flashcards_nodes_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."flashcards_nodes"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "flashcards_placements" ADD CONSTRAINT "flashcards_placements_card_id_flashcards_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."flashcards_cards"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "flashcards_placements" ADD CONSTRAINT "flashcards_placements_node_id_flashcards_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."flashcards_nodes"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "flashcards_placements" ADD CONSTRAINT "flashcards_placements_deck_id_flashcards_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."flashcards_decks"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX "flashcards_decks_name_idx" ON "flashcards_decks" USING btree ("name");
-- singularity:claims

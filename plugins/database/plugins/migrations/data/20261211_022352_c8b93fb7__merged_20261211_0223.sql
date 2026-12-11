-- singularity:snapshot id=4a773e9a-74c1-46fa-aab7-ad9b83333026 parents=686d7c9d-d32d-43f3-ba14-246cd910c7fc
-- singularity:supersedes d08044a8
-- singularity:supersedes d08044a8 <- fb616f4f 8016b92d
-- singularity:phase expand
CREATE TABLE "flashcards_answers" (
	"round_id" text NOT NULL,
	"seq" integer NOT NULL,
	"card_id" text NOT NULL,
	"direction" text NOT NULL,
	"answer" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flashcards_answers_round_id_seq_pk" PRIMARY KEY("round_id","seq")
);
CREATE TABLE "flashcards_memory" (
	"card_id" text NOT NULL,
	"direction" text NOT NULL,
	"deck_id" text NOT NULL,
	"step" integer NOT NULL,
	"rest_until" timestamp with time zone,
	"last_answer" text NOT NULL,
	"last_answered_at" timestamp with time zone NOT NULL,
	"last_missed_round_id" text,
	CONSTRAINT "flashcards_memory_card_id_direction_pk" PRIMARY KEY("card_id","direction")
);
CREATE TABLE "flashcards_rounds" (
	"id" text PRIMARY KEY NOT NULL,
	"deck_id" text NOT NULL,
	"mode" text NOT NULL,
	"show_faces" jsonb NOT NULL,
	"recall_faces" jsonb NOT NULL,
	"direction" text NOT NULL,
	"seed" integer NOT NULL,
	"items" jsonb NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
CREATE INDEX "flashcards_memory_deck_direction_idx" ON "flashcards_memory" USING btree ("deck_id","direction");
CREATE INDEX "flashcards_memory_missed_round_idx" ON "flashcards_memory" USING btree ("last_missed_round_id");
CREATE INDEX "flashcards_rounds_deck_started_idx" ON "flashcards_rounds" USING btree ("deck_id","started_at");
-- singularity:phase contract
ALTER TABLE "flashcards_answers" ADD CONSTRAINT "flashcards_answers_round_id_flashcards_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."flashcards_rounds"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "flashcards_memory" ADD CONSTRAINT "flashcards_memory_card_id_flashcards_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."flashcards_cards"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "flashcards_memory" ADD CONSTRAINT "flashcards_memory_deck_id_flashcards_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."flashcards_decks"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "flashcards_memory" ADD CONSTRAINT "flashcards_memory_last_missed_round_id_flashcards_rounds_id_fk" FOREIGN KEY ("last_missed_round_id") REFERENCES "public"."flashcards_rounds"("id") ON DELETE set null ON UPDATE cascade;
ALTER TABLE "flashcards_rounds" ADD CONSTRAINT "flashcards_rounds_deck_id_flashcards_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."flashcards_decks"("id") ON DELETE cascade ON UPDATE cascade;
CREATE UNIQUE INDEX "flashcards_rounds_one_open_idx" ON "flashcards_rounds" USING btree ("deck_id") WHERE finished_at is null;
-- singularity:claims

-- singularity:snapshot id=18b97a24-18c2-4225-bd64-5603fe826351 parents=92374fdd-af94-4c18-b99f-0ee37aa1d5a0
-- singularity:supersedes d7a51129
-- singularity:supersedes d7a51129 <- 3efaae2f 8087c204
-- singularity:phase expand
CREATE TABLE "flashcards_ask_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"deck_id" text NOT NULL,
	"card_id" text NOT NULL,
	"round_id" text NOT NULL,
	"turn" integer NOT NULL,
	"pos" integer NOT NULL,
	"role" text NOT NULL,
	"state" text NOT NULL,
	"text" text,
	"reply" jsonb,
	"last_answer" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX "flashcards_ask_messages_card_idx" ON "flashcards_ask_messages" USING btree ("card_id","created_at");
CREATE INDEX "flashcards_ask_messages_thread_idx" ON "flashcards_ask_messages" USING btree ("round_id","turn");
-- singularity:phase contract
ALTER TABLE "flashcards_ask_messages" ADD CONSTRAINT "flashcards_ask_messages_deck_id_flashcards_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."flashcards_decks"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "flashcards_ask_messages" ADD CONSTRAINT "flashcards_ask_messages_card_id_flashcards_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."flashcards_cards"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "flashcards_ask_messages" ADD CONSTRAINT "flashcards_ask_messages_round_id_flashcards_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."flashcards_rounds"("id") ON DELETE cascade ON UPDATE no action;
-- singularity:claims

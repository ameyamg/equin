-- singularity:snapshot id=e52a0f59-af0f-4b7c-aa22-48d99716162f parents=42b1c934-e32f-4dae-bb97-ce6b9cdf9927
-- singularity:supersedes 22a76b30
-- singularity:supersedes 22a76b30 <- 312ab163
-- singularity:supersedes 312ab163 <- 53ead011
-- singularity:phase expand
ALTER TABLE "flashcards_decks" ADD COLUMN "fields" jsonb;
ALTER TABLE "flashcards_decks" ADD COLUMN "filled_fields" jsonb DEFAULT '[]'::jsonb NOT NULL;
-- singularity:phase contract
ALTER TABLE "flashcards_decks" ALTER COLUMN "fields" SET NOT NULL;
ALTER TABLE "flashcards_decks" DROP COLUMN "kind";
-- singularity:claims
-- 20261211_173857__flashcards_kinds_to_fields

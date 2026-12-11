-- singularity:snapshot id=b4db0748-c27c-4a2e-a78c-21296fb8e11d parents=05a6ad5f-f1ca-48e3-b46a-5e1d88a5b585
-- singularity:supersedes 53b253ca
-- singularity:phase expand
ALTER TABLE "flashcards_memory" ADD COLUMN "fsrs" jsonb;
-- singularity:phase contract
ALTER TABLE "flashcards_memory" ALTER COLUMN "fsrs" SET NOT NULL;
ALTER TABLE "flashcards_memory" DROP COLUMN "step";
ALTER TABLE "flashcards_memory" DROP COLUMN "rest_until";
-- singularity:claims
-- 20261211_121634__flashcards_memory_fsrs_reset

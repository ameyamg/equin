-- singularity:snapshot id=fbf8d124-ab5e-42c7-9820-c005d1551f4d parents=29783dab-5145-4a1a-8ea1-b5b9da995da7
-- singularity:supersedes 6206437e
-- singularity:phase expand
-- singularity:phase contract
ALTER TABLE "flashcards_decks" DROP COLUMN "last_mode";
-- singularity:claims

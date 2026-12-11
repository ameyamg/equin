-- singularity:snapshot id=5ed235d0-5e88-432d-9d9f-7a37d0a61f99 parents=4cd42d5a-cf6c-4933-86bd-7d20e2300b2d
-- singularity:supersedes f9921d04
-- singularity:phase expand
ALTER TABLE "flashcards_answers" ADD COLUMN "amends" integer;
ALTER TABLE "flashcards_answers" ADD COLUMN "before" jsonb;
-- singularity:phase contract
-- singularity:claims

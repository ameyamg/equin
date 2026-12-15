-- singularity:snapshot id=b734136d-d5ee-408c-b0ab-5bd2f175f706 parents=b80738d0-73e4-42a2-8767-7f8c0951ee61
-- singularity:supersedes 46da92ce
-- singularity:supersedes 46da92ce <- 6750e38a
-- singularity:phase expand
ALTER TABLE "flashcards_decks" ADD COLUMN "answer_faces" jsonb;
-- singularity:phase contract
-- singularity:claims

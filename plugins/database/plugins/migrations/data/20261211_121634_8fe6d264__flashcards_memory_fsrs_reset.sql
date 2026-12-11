-- Custom SQL migration file, put your code below! --
-- migration: 20261211_121634__flashcards_memory_fsrs_reset --
-- Flashcards moves to FSRS: what was known per card is started fresh (the user's
-- choice), and every answer's `before` (the old step) is dropped — an answer
-- logged before FSRS cannot be changed.
DELETE FROM "flashcards_memory";
UPDATE "flashcards_answers" SET "before" = NULL WHERE "before" IS NOT NULL;

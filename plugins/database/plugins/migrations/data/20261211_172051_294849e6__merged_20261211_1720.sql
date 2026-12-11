-- singularity:snapshot id=42b1c934-e32f-4dae-bb97-ce6b9cdf9927 parents=08966063-d341-45d8-9344-789b82cc4f01
-- singularity:supersedes 31c4ac51
-- singularity:supersedes 31c4ac51 <- 3adb1946
-- singularity:phase expand
ALTER TABLE "mail_given_sorts" ADD COLUMN "journey" jsonb;
ALTER TABLE "mail_message_sorts" ADD COLUMN "journey" jsonb;
-- singularity:phase contract
-- singularity:claims

-- singularity:snapshot id=ff3b25a9-a407-4112-9f1a-8aa814cd2ba3 parents=ab5f0f3c-b76c-4c24-9147-739cb9e0696b
-- singularity:supersedes 486e5393
-- singularity:supersedes 486e5393 <- 3a2deece
-- singularity:phase expand
CREATE INDEX "conversations_ended_id_idx" ON "conversations" USING btree ("ended_at" DESC NULLS LAST,"id");
-- singularity:phase contract
-- singularity:claims

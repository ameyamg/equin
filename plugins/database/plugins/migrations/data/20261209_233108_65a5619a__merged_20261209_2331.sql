-- singularity:snapshot id=8a7ba5bd-7c32-4abc-bf47-e1ad82825380 parents=a4448463-3469-43cd-aea8-3da7541f3e59
-- singularity:supersedes 96344148
-- singularity:supersedes 96344148 <- aefd83c1
-- singularity:phase expand
ALTER TABLE "attempts" ADD COLUMN "files_pending" boolean DEFAULT false NOT NULL;
-- singularity:phase contract
-- singularity:claims

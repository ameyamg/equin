-- singularity:snapshot id=79c06b68-6ffa-4c06-a11b-d69618519b0b parents=0abf2298-ec0b-41e9-87c7-9655686146cc
-- singularity:supersedes 57a9dd9c
-- singularity:supersedes 57a9dd9c <- 2829f378
-- singularity:phase expand
ALTER TABLE "tasks_ext_source_url" ADD COLUMN "view" jsonb;
-- singularity:phase contract
-- singularity:claims

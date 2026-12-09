-- singularity:snapshot id=284c5295-7297-453d-840e-c7f17cc26b5c parents=fc05c570-8212-4c7e-909e-c94a4eee2de0
-- singularity:supersedes eb05771b
-- singularity:supersedes eb05771b <- 89747e39
-- singularity:phase expand
ALTER TABLE "image_gen_requests" ADD COLUMN "ticket" jsonb;
-- singularity:phase contract
-- singularity:claims

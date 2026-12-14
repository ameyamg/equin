-- singularity:snapshot id=590d226d-379c-46a4-8960-6ce6db71168d parents=4ff5ae9d-5def-4fe1-acf5-cd5080e0313a
-- singularity:supersedes d822390a
-- singularity:supersedes d822390a <- 7772cb6b
-- singularity:supersedes 7772cb6b <- a9bbe9ef cdb38464
-- singularity:phase expand
ALTER TABLE "entity_versions" ADD COLUMN "bases" jsonb DEFAULT '[]'::jsonb NOT NULL;
-- singularity:phase contract
-- singularity:claims

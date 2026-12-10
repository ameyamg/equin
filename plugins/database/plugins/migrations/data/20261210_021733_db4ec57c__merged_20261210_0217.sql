-- singularity:snapshot id=64408a88-5c86-4b24-a83d-bfae11067de0 parents=5c2beba2-7a0c-4e29-9a38-392fc9e9bf1a
-- singularity:supersedes 6f0808d2
-- singularity:phase expand
ALTER TABLE "tasks_ext_workspace" ADD COLUMN "project" text GENERATED ALWAYS AS (CASE WHEN spec ->> 'kind' = 'repo' THEN spec ->> 'project' END) STORED;
-- singularity:phase contract
-- singularity:claims

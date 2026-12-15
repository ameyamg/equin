-- singularity:snapshot id=29783dab-5145-4a1a-8ea1-b5b9da995da7 parents=b734136d-d5ee-408c-b0ab-5bd2f175f706
-- singularity:supersedes 25bbb621
-- singularity:phase expand
ALTER TABLE "deploy_runs" ADD COLUMN "dial" jsonb;
-- singularity:phase contract
-- singularity:claims

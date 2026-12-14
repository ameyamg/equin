-- singularity:snapshot id=bf74365b-481e-4741-86f1-3ecd48584577 parents=e52a0f59-af0f-4b7c-aa22-48d99716162f
-- singularity:supersedes b540fb4c
-- singularity:phase expand
ALTER TABLE "stats_commit_lines" DROP CONSTRAINT "stats_commit_lines_parallel";
ALTER TABLE "stats_commit_lines" ADD COLUMN "exts" text[];
-- singularity:phase contract
ALTER TABLE "stats_commit_lines" ALTER COLUMN "exts" SET NOT NULL;
ALTER TABLE "stats_commit_lines" ADD CONSTRAINT "stats_commit_lines_parallel" CHECK (cardinality("stats_commit_lines"."paths") = cardinality("stats_commit_lines"."added") AND cardinality("stats_commit_lines"."paths") = cardinality("stats_commit_lines"."removed") AND cardinality("stats_commit_lines"."paths") = cardinality("stats_commit_lines"."exts"));
-- singularity:claims
-- 20261214_150000__stats_commit_lines_exts

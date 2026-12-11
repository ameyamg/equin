-- singularity:snapshot id=08966063-d341-45d8-9344-789b82cc4f01 parents=b1ed3ced-744f-4dbc-91fe-5b854937d4ff
-- singularity:supersedes 8424c313
-- singularity:phase expand
CREATE TABLE "stats_commit_lines" (
	"sha" text PRIMARY KEY NOT NULL,
	"paths" text[] NOT NULL,
	"added" integer[] NOT NULL,
	"removed" integer[] NOT NULL,
	CONSTRAINT "stats_commit_lines_parallel" CHECK (cardinality("stats_commit_lines"."paths") = cardinality("stats_commit_lines"."added") AND cardinality("stats_commit_lines"."paths") = cardinality("stats_commit_lines"."removed"))
);
CREATE TABLE "stats_commit_lines_covered" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"tip" text NOT NULL,
	CONSTRAINT "stats_commit_lines_covered_one_row" CHECK ("stats_commit_lines_covered"."singleton")
);
-- singularity:phase contract
-- singularity:claims

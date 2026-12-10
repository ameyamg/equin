-- singularity:snapshot id=5c2beba2-7a0c-4e29-9a38-392fc9e9bf1a parents=8a7ba5bd-7c32-4abc-bf47-e1ad82825380
-- singularity:supersedes 53e6938b
-- singularity:supersedes 53e6938b <- aa4fd74c
-- singularity:phase expand
CREATE TABLE "project_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"command" text NOT NULL,
	"command_line" text NOT NULL,
	"target" text NOT NULL,
	"purpose" text NOT NULL,
	"attempt_id" text,
	"conversation_id" text,
	"checkout" text NOT NULL,
	"head_sha" text NOT NULL,
	"landed_sha" text,
	"status" text NOT NULL,
	"exit_code" integer,
	"op_slug" text NOT NULL,
	"op_id" text,
	"log_path" text NOT NULL,
	"result" jsonb,
	"message" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone
);
CREATE INDEX "project_runs_started_idx" ON "project_runs" USING btree ("started_at" DESC NULLS LAST);
-- singularity:phase contract
CREATE UNIQUE INDEX "project_runs_inflight_uniq" ON "project_runs" USING btree ("project_id","command","checkout") WHERE "project_runs"."finished_at" IS NULL;
-- singularity:claims

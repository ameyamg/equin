-- singularity:snapshot id=e10d671c-44f5-4ac3-9dba-bb9556355e8c parents=98f2197a-78db-4b4a-a5df-5bc3dfc0a94f
-- singularity:supersedes f73c354e
-- singularity:phase expand
CREATE TABLE "outcomeReport_restingOnUser_triggers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_name" text NOT NULL,
	"job_with" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"one_shot" boolean DEFAULT true NOT NULL,
	"declared" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"task_id" text
);
CREATE INDEX "outcomeReport_restingOnUser_triggers_taskId_idx" ON "outcomeReport_restingOnUser_triggers" USING btree ("task_id") WHERE enabled;
-- singularity:phase contract
-- singularity:claims

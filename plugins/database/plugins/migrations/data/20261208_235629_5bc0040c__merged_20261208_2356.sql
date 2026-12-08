-- singularity:snapshot id=fc05c570-8212-4c7e-909e-c94a4eee2de0 parents=5a0cbf29-f671-4779-b5d2-858ea67bd654
-- singularity:supersedes 23a01cd8
-- singularity:supersedes 23a01cd8 <- 04777558 8bdbf671
-- singularity:phase expand
CREATE TABLE "deploy_deployments_ext_auto_update" (
	"parent_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL,
	"hour" integer NOT NULL,
	"zone" text NOT NULL,
	"last_window_day" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "deploy_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"deployment_id" text NOT NULL,
	"need_sha" text NOT NULL,
	"source" text NOT NULL,
	"requested_by" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"run_id" text,
	"message" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
CREATE INDEX "deploy_requests_deployment_created_idx" ON "deploy_requests" USING btree ("deployment_id","created_at" DESC NULLS LAST);
CREATE INDEX "deploy_requests_open_idx" ON "deploy_requests" USING btree ("deployment_id") WHERE "deploy_requests"."status" IN ('pending', 'deploying');
-- singularity:phase contract
ALTER TABLE "deploy_deployments_ext_auto_update" ADD CONSTRAINT "deploy_deployments_ext_auto_update_parent_id_deploy_deployments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."deploy_deployments"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "deploy_requests" ADD CONSTRAINT "deploy_requests_deployment_id_deploy_deployments_id_fk" FOREIGN KEY ("deployment_id") REFERENCES "public"."deploy_deployments"("id") ON DELETE cascade ON UPDATE no action;
-- singularity:claims

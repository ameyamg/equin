-- singularity:snapshot id=d2510867-541a-4bf2-b0a7-37ab23daeef8 parents=95353254-21c3-42da-8813-821d6cf66d3b
-- singularity:supersedes db49cc1c
-- singularity:supersedes db49cc1c <- 780b221d
-- singularity:phase expand
CREATE TABLE "privilegedAccess_grantClosed_triggers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_name" text NOT NULL,
	"job_with" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"one_shot" boolean DEFAULT true NOT NULL,
	"declared" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "privileged_grants" DROP CONSTRAINT "privileged_grants_open_has_token";
DROP INDEX "privileged_grants_live_per_conversation_idx";
ALTER TABLE "privileged_grants" ADD COLUMN "box_server_id" text;
ALTER TABLE "privileged_grants" ADD COLUMN "box_site" text;
ALTER TABLE "privileged_grants" ADD COLUMN "box_tier" integer;
ALTER TABLE "privileged_grants" ADD COLUMN "assertion" text;
-- singularity:phase contract
CREATE UNIQUE INDEX "privileged_grants_live_per_conversation_kind_idx" ON "privileged_grants" USING btree ("conversation_id","kind") WHERE "privileged_grants"."state" IN ('requested', 'open');
ALTER TABLE "privileged_grants" ADD CONSTRAINT "privileged_grants_open_has_credential" CHECK ("privileged_grants"."state" <> 'open' OR ("privileged_grants"."expires_at" IS NOT NULL AND CASE "privileged_grants"."kind" WHEN 'main.write' THEN "privileged_grants"."token_sha256" IS NOT NULL ELSE "privileged_grants"."assertion" IS NOT NULL END));
ALTER TABLE "privileged_grants" ADD CONSTRAINT "privileged_grants_box_scope_iff_box_window" CHECK (("privileged_grants"."kind" = 'box.window') = COALESCE("privileged_grants"."box_server_id" IS NOT NULL AND "privileged_grants"."box_site" IS NOT NULL AND "privileged_grants"."box_tier" IN (2, 3), false));
-- singularity:claims

-- singularity:snapshot id=95353254-21c3-42da-8813-821d6cf66d3b parents=9c7772b2-68bc-4617-8a16-aab87d11613c
-- singularity:supersedes ef023ac4
-- singularity:phase expand
CREATE TABLE "main_write_gate" (
	"gate" text PRIMARY KEY NOT NULL,
	"enforce" boolean NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "main_write_gate_one_row" CHECK ("main_write_gate"."gate" = 'main')
);
CREATE TABLE "privileged_approvers" (
	"credential_id" text PRIMARY KEY NOT NULL,
	"public_key" text NOT NULL,
	"role" text NOT NULL,
	"rp_id" text NOT NULL,
	"label" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
CREATE TABLE "privileged_audit" (
	"id" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"event" text NOT NULL,
	"grant_id" text,
	"detail" text NOT NULL,
	"nonce" text
);
CREATE TABLE "privileged_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"conversation_id" text NOT NULL,
	"task_id" text NOT NULL,
	"reason" text NOT NULL,
	"minutes" integer NOT NULL,
	"state" text NOT NULL,
	"close_reason" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"approval" text,
	"approver_credential_id" text,
	"deny_note" text,
	"token_sha256" text,
	"statement" text,
	"writes" integer DEFAULT 0 NOT NULL,
	"last_write_at" timestamp with time zone,
	CONSTRAINT "privileged_grants_close_reason_iff_closed" CHECK (("privileged_grants"."state" = 'closed') = ("privileged_grants"."close_reason" IS NOT NULL)),
	CONSTRAINT "privileged_grants_open_has_token" CHECK ("privileged_grants"."state" <> 'open' OR ("privileged_grants"."token_sha256" IS NOT NULL AND "privileged_grants"."expires_at" IS NOT NULL))
);
CREATE INDEX "privileged_audit_at_idx" ON "privileged_audit" USING btree ("at" DESC NULLS LAST,"id");
CREATE INDEX "privileged_grants_requested_at_idx" ON "privileged_grants" USING btree ("requested_at" DESC NULLS LAST,"id");
-- singularity:phase contract
CREATE UNIQUE INDEX "privileged_audit_nonce_idx" ON "privileged_audit" USING btree ("nonce");
CREATE UNIQUE INDEX "privileged_grants_token_idx" ON "privileged_grants" USING btree ("token_sha256");
CREATE UNIQUE INDEX "privileged_grants_live_per_conversation_idx" ON "privileged_grants" USING btree ("conversation_id") WHERE "privileged_grants"."state" IN ('requested', 'open');
-- singularity:claims

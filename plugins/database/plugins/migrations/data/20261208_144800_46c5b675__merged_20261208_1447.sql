-- singularity:snapshot id=7e263074-84bc-42c5-9179-eeea7c3494cd parents=a02ed819-e629-427d-a887-8da6330213f5
-- singularity:supersedes da79bcc6
-- singularity:supersedes da79bcc6 <- 95293548
-- singularity:phase expand
CREATE TABLE "privileged_approver_changes" (
	"nonce" text PRIMARY KEY NOT NULL,
	"statement" text NOT NULL,
	"credential_id" text NOT NULL,
	"client_data_j_s_o_n" text NOT NULL,
	"authenticator_data" text NOT NULL,
	"signature" text NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"applied_at" timestamp with time zone NOT NULL
);
CREATE TABLE "privilegedAccess_approversChanged_triggers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_name" text NOT NULL,
	"job_with" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"one_shot" boolean DEFAULT true NOT NULL,
	"declared" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX "privileged_approver_changes_expires_at_idx" ON "privileged_approver_changes" USING btree ("expires_at");
CREATE INDEX "privileged_approver_changes_applied_at_idx" ON "privileged_approver_changes" USING btree ("applied_at");
-- singularity:phase contract
-- singularity:claims

-- singularity:snapshot id=e671df92-2e2a-4217-8860-62a4fbec4f89 parents=23b6ae4a-e898-415e-9245-b857b90d185a
-- singularity:supersedes 0a8d7ae4
-- singularity:phase expand
CREATE TABLE "billing_counts" (
	"count_key" text PRIMARY KEY NOT NULL,
	"meter" text NOT NULL,
	"period_key" text NOT NULL,
	"units" integer NOT NULL,
	"last_counted_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX "billing_counts_meter_period_idx" ON "billing_counts" USING btree ("meter","period_key");
-- singularity:phase contract
-- singularity:claims

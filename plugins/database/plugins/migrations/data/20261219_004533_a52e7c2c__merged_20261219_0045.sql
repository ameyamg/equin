-- singularity:snapshot id=f2ead365-1fa5-46c9-aadf-dd437e2d22eb parents=ff3b25a9-a407-4112-9f1a-8aa814cd2ba3
-- singularity:supersedes 706179be
-- singularity:phase expand
CREATE TABLE "latency_ledger_recovery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"socket" text NOT NULL,
	"dropped_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	"awake_ms" double precision NOT NULL,
	"censored" boolean NOT NULL,
	"excluded" boolean NOT NULL,
	"route" text NOT NULL,
	"replayed" integer NOT NULL,
	"client_id" text,
	"automated" boolean
);
CREATE INDEX "latency_ledger_recovery_dropped_idx" ON "latency_ledger_recovery" USING btree ("dropped_at");
-- singularity:phase contract
-- singularity:claims

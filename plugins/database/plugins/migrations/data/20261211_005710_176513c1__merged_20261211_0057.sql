-- singularity:snapshot id=de096cb2-6e12-45e6-b3f1-40d0980d98df parents=e671df92-2e2a-4217-8860-62a4fbec4f89
-- singularity:supersedes 454daa6b
-- singularity:phase expand
CREATE TABLE "billing_custom_meters" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"account" text NOT NULL,
	"console_url" text,
	"meter" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "billing_manual_entries" (
	"meter" text NOT NULL,
	"reading" jsonb NOT NULL,
	"entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_manual_entries_meter_entered_at_pk" PRIMARY KEY("meter","entered_at")
);
-- singularity:phase contract
-- singularity:claims

-- singularity:snapshot id=686d7c9d-d32d-43f3-ba14-246cd910c7fc parents=b2b551a1-3cd1-4ca1-a57a-8790409e9775
-- singularity:supersedes dcec5ff1
-- singularity:phase expand
CREATE TABLE "billing_readings" (
	"meter" text NOT NULL,
	"result" jsonb NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_readings_meter_read_at_pk" PRIMARY KEY("meter","read_at")
);
-- singularity:phase contract
-- singularity:claims

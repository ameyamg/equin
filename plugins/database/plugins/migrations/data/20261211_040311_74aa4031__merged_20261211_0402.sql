-- singularity:snapshot id=92374fdd-af94-4c18-b99f-0ee37aa1d5a0 parents=fa7f8aac-2b10-480d-9ed3-b228cac5f654
-- singularity:supersedes 079e96e6
-- singularity:supersedes 079e96e6 <- 7e582386
-- singularity:phase expand
CREATE TABLE "health_acknowledgement" (
	"row_id" text PRIMARY KEY NOT NULL,
	"ack_key" text NOT NULL,
	"acknowledged_at" timestamp with time zone DEFAULT now() NOT NULL
);
-- singularity:phase contract
-- singularity:claims

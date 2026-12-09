-- singularity:snapshot id=ffd7fb72-65f2-44cf-b639-a110ba04eadf parents=1f1f1a58-6a1f-472e-af62-014d9e9935b1
-- singularity:supersedes f11acf50
-- singularity:phase expand
CREATE TABLE "mail_upcoming_hides" (
	"account_id" text NOT NULL,
	"message_id" text NOT NULL,
	"hidden_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_upcoming_hides_account_id_message_id_pk" PRIMARY KEY("account_id","message_id")
);
-- singularity:phase contract
-- singularity:claims

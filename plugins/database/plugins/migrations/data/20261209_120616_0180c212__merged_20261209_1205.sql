-- singularity:snapshot id=096c27c0-e4b7-438c-a65b-725763fa2247 parents=ffd7fb72-65f2-44cf-b639-a110ba04eadf
-- singularity:supersedes 694d55f9
-- singularity:supersedes 694d55f9 <- cf28cf88
-- singularity:phase expand
CREATE TABLE "mail_trusted_senders" (
	"account_id" text NOT NULL,
	"sender_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_trusted_senders_account_id_sender_key_pk" PRIMARY KEY("account_id","sender_key")
);
-- singularity:phase contract
-- singularity:claims

-- singularity:snapshot id=7d42ee6b-135f-4a54-91a0-b40416769b8b parents=f17c3085-d285-462e-b78f-9f4d7b827d59
-- singularity:supersedes ee4a2fd6
-- singularity:supersedes ee4a2fd6 <- 012f47a1
-- singularity:phase expand
CREATE TABLE "mail_parcel_clears" (
	"account_id" text NOT NULL,
	"key" text NOT NULL,
	"cleared_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_parcel_clears_account_id_key_pk" PRIMARY KEY("account_id","key")
);
-- singularity:phase contract
-- singularity:claims

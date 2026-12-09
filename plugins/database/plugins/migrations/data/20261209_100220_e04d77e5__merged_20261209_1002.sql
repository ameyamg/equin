-- singularity:snapshot id=f17c3085-d285-462e-b78f-9f4d7b827d59 parents=284c5295-7297-453d-840e-c7f17cc26b5c
-- singularity:supersedes 4bd3b132
-- singularity:phase expand
CREATE TABLE "mail_contacts" (
	"address" text PRIMARY KEY NOT NULL,
	"name" text,
	"saved" boolean NOT NULL
);
-- singularity:phase contract
-- singularity:claims

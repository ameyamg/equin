-- singularity:snapshot id=028b5530-ec84-4888-b3b1-f9fbe2426244 parents=bd9aa6d1-c084-42a1-a563-744196f4e5a5
-- singularity:supersedes f7a077af
-- singularity:supersedes f7a077af <- 131feef3
-- singularity:phase expand
CREATE TABLE "jukebox_searches" (
	"query" text PRIMARY KEY NOT NULL,
	"searched_at" timestamp with time zone DEFAULT now() NOT NULL
);
-- singularity:phase contract
-- singularity:claims

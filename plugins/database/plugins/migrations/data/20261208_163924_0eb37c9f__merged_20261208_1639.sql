-- singularity:snapshot id=4b9868c5-5503-48c0-997d-25c09642ba0d parents=79c06b68-6ffa-4c06-a11b-d69618519b0b
-- singularity:supersedes 200b5e41
-- singularity:supersedes 200b5e41 <- 89324a26
-- singularity:phase expand
CREATE TABLE "deploy_servers_ext_os" (
	"parent_id" text PRIMARY KEY NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"read" jsonb NOT NULL,
	"security_seen" jsonb NOT NULL,
	"caddy_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
-- singularity:phase contract
ALTER TABLE "deploy_servers_ext_os" ADD CONSTRAINT "deploy_servers_ext_os_parent_id_deploy_servers_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."deploy_servers"("id") ON DELETE cascade ON UPDATE cascade;
-- singularity:claims

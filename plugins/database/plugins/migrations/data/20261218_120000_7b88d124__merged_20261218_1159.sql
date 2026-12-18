-- singularity:snapshot id=5402f871-c28a-48b8-a4e8-62546c180e01 parents=fbf8d124-ab5e-42c7-9820-c005d1551f4d
-- singularity:supersedes cd01172c
-- singularity:phase expand
CREATE TABLE "tasks_ext_user_request" (
	"parent_id" text PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"words" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
-- singularity:phase contract
ALTER TABLE "tasks_ext_user_request" ADD CONSTRAINT "tasks_ext_user_request_parent_id_tasks_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE cascade;
-- singularity:claims

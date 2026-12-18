-- singularity:snapshot id=800d386a-bcb6-4a6a-aa04-65d2c74467c1 parents=5402f871-c28a-48b8-a4e8-62546c180e01
-- singularity:supersedes 8bb05536
-- singularity:supersedes 8bb05536 <- 484971b1
-- singularity:supersedes 484971b1 <- 56074171
-- singularity:phase expand
CREATE TABLE "task_request_person_words" (
	"id" text PRIMARY KEY DEFAULT 'ptw-' || gen_random_uuid() NOT NULL,
	"task_id" text NOT NULL,
	"source" text NOT NULL,
	"words" text NOT NULL,
	"for_text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_request_person_words_description_has_text" CHECK (("task_request_person_words"."source" = 'description') = ("task_request_person_words"."for_text" IS NOT NULL))
);
CREATE INDEX "task_request_person_words_task_idx" ON "task_request_person_words" USING btree ("task_id");
-- singularity:phase contract
ALTER TABLE "task_request_person_words" ADD CONSTRAINT "task_request_person_words_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;
-- singularity:claims

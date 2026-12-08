-- singularity:snapshot id=5a0cbf29-f671-4779-b5d2-858ea67bd654 parents=4b9868c5-5503-48c0-997d-25c09642ba0d
-- singularity:supersedes b893a811
-- singularity:phase expand
CREATE TABLE "image_gen_images" (
	"id" text PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"index" integer NOT NULL,
	"state" text NOT NULL,
	"attachment_id" text,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"revised_prompt" text,
	"seed" double precision,
	"provider_state" jsonb,
	"cost_usd" double precision,
	"error" jsonb,
	"prompt" text NOT NULL,
	"model" text NOT NULL,
	"provider" text NOT NULL,
	"settings" jsonb NOT NULL,
	"origin" text NOT NULL,
	"conversation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "image_gen_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"prompt" text NOT NULL,
	"model" text NOT NULL,
	"provider" text NOT NULL,
	"settings" jsonb NOT NULL,
	"references" jsonb NOT NULL,
	"origin" text NOT NULL,
	"conversation_id" text,
	"state" text NOT NULL,
	"error" jsonb,
	"estimated_usd" double precision NOT NULL,
	"cost_usd" double precision,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
CREATE TABLE "image_gen_images_attachments" (
	"owner_id" text NOT NULL,
	"attachment_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "image_gen_images_attachments_owner_id_attachment_id_pk" PRIMARY KEY("owner_id","attachment_id")
);
CREATE TABLE "image_gen_requests_attachments" (
	"owner_id" text NOT NULL,
	"attachment_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "image_gen_requests_attachments_owner_id_attachment_id_pk" PRIMARY KEY("owner_id","attachment_id")
);
CREATE INDEX "image_gen_images_created_idx" ON "image_gen_images" USING btree ("created_at");
CREATE INDEX "image_gen_images_origin_idx" ON "image_gen_images" USING btree ("origin","created_at");
CREATE INDEX "image_gen_images_by_conv_idx" ON "image_gen_images" USING btree ("conversation_id","created_at");
CREATE INDEX "image_gen_images_by_request_idx" ON "image_gen_images" USING btree ("request_id","index");
CREATE INDEX "image_gen_requests_by_conv_idx" ON "image_gen_requests" USING btree ("conversation_id","created_at");
CREATE INDEX "image_gen_requests_created_idx" ON "image_gen_requests" USING btree ("created_at");
-- singularity:phase contract
ALTER TABLE "image_gen_images" ADD CONSTRAINT "image_gen_images_request_id_image_gen_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."image_gen_requests"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "image_gen_images_attachments" ADD CONSTRAINT "image_gen_images_attachments_owner_id_image_gen_images_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."image_gen_images"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "image_gen_images_attachments" ADD CONSTRAINT "image_gen_images_attachments_attachment_id_attachments_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachments"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "image_gen_requests_attachments" ADD CONSTRAINT "image_gen_requests_attachments_owner_id_image_gen_requests_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."image_gen_requests"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "image_gen_requests_attachments" ADD CONSTRAINT "image_gen_requests_attachments_attachment_id_attachments_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachments"("id") ON DELETE cascade ON UPDATE cascade;
-- singularity:claims

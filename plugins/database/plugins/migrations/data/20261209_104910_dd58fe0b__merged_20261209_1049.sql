-- singularity:snapshot id=1f1f1a58-6a1f-472e-af62-014d9e9935b1 parents=7d42ee6b-135f-4a54-91a0-b40416769b8b
-- singularity:supersedes 51e73706
-- singularity:supersedes 51e73706 <- 30f4cd17
-- singularity:phase expand
ALTER TABLE "image_gen_images" ADD COLUMN "comparison_id" text;
ALTER TABLE "image_gen_images" ADD COLUMN "comparison_index" integer;
ALTER TABLE "image_gen_requests" ADD COLUMN "comparison_id" text;
ALTER TABLE "image_gen_requests" ADD COLUMN "comparison_index" integer;
CREATE INDEX "image_gen_images_by_comparison_idx" ON "image_gen_images" USING btree ("comparison_id","comparison_index","index");
CREATE INDEX "image_gen_requests_by_comparison_idx" ON "image_gen_requests" USING btree ("comparison_id","comparison_index");
-- singularity:phase contract
-- singularity:claims

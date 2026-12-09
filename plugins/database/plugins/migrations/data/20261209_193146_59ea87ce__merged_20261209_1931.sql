-- singularity:snapshot id=72c0ddcc-5f9f-47c6-8ce3-0b76a2d2cd35 parents=096c27c0-e4b7-438c-a65b-725763fa2247
-- singularity:supersedes d3dfd53b
-- singularity:phase expand
ALTER TABLE "image_gen_images" ADD COLUMN "deleted_at" timestamp with time zone;
ALTER TABLE "image_gen_images" ADD COLUMN "trash_entry_id" text;
-- singularity:phase contract
ALTER TABLE "image_gen_images" ADD CONSTRAINT "image_gen_images_trash_ck" CHECK (("image_gen_images"."deleted_at" IS NULL) = ("image_gen_images"."trash_entry_id" IS NULL));
-- singularity:claims

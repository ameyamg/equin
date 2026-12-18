-- singularity:snapshot id=abe8ddd8-af70-447c-8d13-d116804a050f parents=800d386a-bcb6-4a6a-aa04-65d2c74467c1
-- singularity:supersedes 0b4757fc
-- singularity:phase expand
ALTER TABLE "privileged_grants" DROP CONSTRAINT "privileged_grants_box_scope_iff_box_window";
ALTER TABLE "privileged_grants" ADD COLUMN "box_server_name" text;
-- singularity:phase contract
ALTER TABLE "privileged_grants" ADD CONSTRAINT "privileged_grants_box_scope_iff_box_window" CHECK (("privileged_grants"."kind" = 'box.window') = COALESCE("privileged_grants"."box_server_id" IS NOT NULL AND "privileged_grants"."box_tier" IN (2, 3) AND ("privileged_grants"."box_tier" = 3 OR "privileged_grants"."box_site" IS NOT NULL), false)
        AND ("privileged_grants"."kind" = 'box.window' OR ("privileged_grants"."box_site" IS NULL AND "privileged_grants"."box_server_name" IS NULL)));
-- singularity:claims

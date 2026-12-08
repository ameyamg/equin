-- singularity:snapshot id=a02ed819-e629-427d-a887-8da6330213f5 parents=d2510867-541a-4bf2-b0a7-37ab23daeef8
-- singularity:supersedes cd19449d
-- singularity:supersedes cd19449d <- 850d2dbf
-- singularity:phase expand
ALTER TABLE "privileged_grants" ADD COLUMN "checkout" text;
ALTER TABLE "privileged_grants" ADD COLUMN "provider_id" text;
CREATE INDEX "privileged_grants_account_window_idx" ON "privileged_grants" USING btree ("checkout","provider_id") WHERE "privileged_grants"."kind" = 'account.write' AND "privileged_grants"."state" = 'open';
-- singularity:phase contract
ALTER TABLE "privileged_grants" ADD CONSTRAINT "privileged_grants_account_write_has_no_token" CHECK ("privileged_grants"."kind" <> 'account.write' OR "privileged_grants"."token_sha256" IS NULL);
ALTER TABLE "privileged_grants" ADD CONSTRAINT "privileged_grants_account_scope_iff_account_write" CHECK (("privileged_grants"."kind" = 'account.write') = COALESCE("privileged_grants"."checkout" IS NOT NULL AND "privileged_grants"."provider_id" IS NOT NULL, false)
        AND ("privileged_grants"."checkout" IS NULL) = ("privileged_grants"."provider_id" IS NULL));
-- singularity:claims

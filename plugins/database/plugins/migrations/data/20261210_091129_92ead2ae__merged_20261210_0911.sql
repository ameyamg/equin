-- singularity:snapshot id=98f2197a-78db-4b4a-a5df-5bc3dfc0a94f parents=f73b143e-0eee-42a3-8b7e-8d97e722b2ae
-- singularity:supersedes 5536ce3b
-- singularity:supersedes 5536ce3b <- ae83e69e
-- singularity:phase expand
ALTER TABLE "tasks_ext_mandate" ADD COLUMN "chain" jsonb;
ALTER TABLE "tasks_ext_mandate" ADD COLUMN "stated" boolean DEFAULT false NOT NULL;
CREATE INDEX "tasks_ext_mandate_chain_idx" ON "tasks_ext_mandate" USING gin ("chain" jsonb_path_ops);
-- singularity:phase contract
ALTER TABLE "tasks_ext_mandate" ALTER COLUMN "chain" SET NOT NULL;
-- singularity:claims
-- 20261210_090526__backfill_task_mandate_chain

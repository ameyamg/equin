-- singularity:snapshot id=88869712-8c2c-4bba-b870-3d6bd5f098cb parents=f2ead365-1fa5-46c9-aadf-dd437e2d22eb
-- singularity:supersedes f1e12cfd
-- singularity:phase expand
ALTER TABLE "deploy_servers" ADD COLUMN "box_enrolled_at" timestamp with time zone;
-- singularity:phase contract
ALTER TABLE "deploy_servers" ADD CONSTRAINT "deploy_servers_enrolled_has_no_deploy_key" CHECK ("deploy_servers"."box_enrolled_at" IS NULL OR "deploy_servers"."ssh_public_key" IS NULL);
-- singularity:claims
-- 20261219_104138__backfill_deploy_server_box_enrolled

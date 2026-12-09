-- singularity:snapshot id=ddeea9a0-fba0-4089-87cf-06375f919584 parents=72c0ddcc-5f9f-47c6-8ce3-0b76a2d2cd35
-- singularity:supersedes 166e2113
-- singularity:phase expand
ALTER TABLE "supervisor_roles" ADD COLUMN "parent_role_id" text;
ALTER TABLE "supervisor_roles" ADD COLUMN "workspace" jsonb;
ALTER TABLE "attempt_deliveries" ADD COLUMN "sha" text;
-- singularity:phase contract
ALTER TABLE "supervisor_roles" ADD CONSTRAINT "supervisor_roles_parent_role_id_supervisor_roles_id_fk" FOREIGN KEY ("parent_role_id") REFERENCES "public"."supervisor_roles"("id") ON DELETE restrict ON UPDATE no action;
-- singularity:claims

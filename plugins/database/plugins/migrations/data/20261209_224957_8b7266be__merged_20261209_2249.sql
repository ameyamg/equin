-- singularity:snapshot id=a4448463-3469-43cd-aea8-3da7541f3e59 parents=ddeea9a0-fba0-4089-87cf-06375f919584
-- singularity:supersedes 3fc08e73
-- singularity:phase expand
ALTER TABLE "compaction_context_sends" ADD COLUMN "agent_id" text;
-- singularity:phase contract
-- singularity:claims

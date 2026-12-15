-- singularity:snapshot id=96aa5c7f-2c24-4b93-98e9-7ea2928c8405 parents=590d226d-379c-46a4-8960-6ce6db71168d
-- singularity:supersedes 0b572429
-- singularity:phase expand
-- singularity:phase contract
DROP TABLE "mail_sender_memo" CASCADE;
DROP TABLE "mail_sender_rules" CASCADE;
ALTER TABLE "mail_sort_corrections" DROP COLUMN "always";
-- singularity:claims

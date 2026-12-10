-- singularity:snapshot id=23b6ae4a-e898-415e-9245-b857b90d185a parents=e10d671c-44f5-4ac3-9dba-bb9556355e8c
-- singularity:supersedes 8aaffd04
-- singularity:phase expand
ALTER TABLE "mail_unsubscribes" ADD COLUMN "one_click_refused" integer;
-- singularity:phase contract
-- singularity:claims

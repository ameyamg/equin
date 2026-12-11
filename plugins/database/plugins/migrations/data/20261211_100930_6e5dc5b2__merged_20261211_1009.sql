-- singularity:snapshot id=4cd42d5a-cf6c-4933-86bd-7d20e2300b2d parents=526287d2-9ee1-4b64-b235-656bc00f7aff
-- singularity:supersedes a43e5798
-- singularity:phase expand
ALTER TABLE "jukebox_songs" ADD COLUMN "original_title" text;
-- singularity:phase contract
-- singularity:claims

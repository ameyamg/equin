-- singularity:snapshot id=526287d2-9ee1-4b64-b235-656bc00f7aff parents=538b79ce-1765-42d3-ba08-9628b5fd3867
-- singularity:supersedes ca87a39e
-- singularity:phase expand
ALTER TABLE "jukebox_songs" ADD COLUMN "added_month" integer GENERATED ALWAYS AS ((EXTRACT(MONTH FROM (added_at AT TIME ZONE 'UTC')))::integer) STORED;
CREATE INDEX "jukebox_songs_added_month_idx" ON "jukebox_songs" USING btree ("added_month");
-- singularity:phase contract
-- singularity:claims

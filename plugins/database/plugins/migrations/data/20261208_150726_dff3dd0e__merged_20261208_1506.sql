-- singularity:snapshot id=0abf2298-ec0b-41e9-87c7-9655686146cc parents=7e263074-84bc-42c5-9179-eeea7c3494cd
-- singularity:supersedes 8fd2409a
-- singularity:phase expand
ALTER TABLE "traces" ADD COLUMN "wall_time" text;
ALTER TABLE "traces" ADD COLUMN "window_span_ms" double precision;
ALTER TABLE "traces" ADD COLUMN "critical" boolean;
-- singularity:phase contract
ALTER TABLE "traces" ALTER COLUMN "wall_time" SET NOT NULL;
ALTER TABLE "traces" ALTER COLUMN "window_span_ms" SET NOT NULL;
ALTER TABLE "traces" ALTER COLUMN "critical" SET NOT NULL;
-- singularity:claims
-- 20261208_145717__backfill_trace_list_columns

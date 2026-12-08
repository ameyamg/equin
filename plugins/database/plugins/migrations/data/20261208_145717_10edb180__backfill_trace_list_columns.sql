-- Custom SQL migration file, put your code below! --
-- migration: 20261208_145717__backfill_trace_list_columns --
-- Fill the traces list columns from the snapshot each row already carries, so
-- no reader projects them out of the TOASTed blob again. Idempotent: only rows
-- not filled yet. Every snapshot carries wallTime / atMs / windowStartMs (v2);
-- an absent trigger.critical is false.
UPDATE "traces"
SET "wall_time" = "snapshot" ->> 'wallTime',
    "window_span_ms" = ("snapshot" ->> 'atMs')::float8 - ("snapshot" ->> 'windowStartMs')::float8,
    "critical" = coalesce(("snapshot" -> 'trigger' ->> 'critical')::boolean, false)
WHERE "wall_time" IS NULL OR "window_span_ms" IS NULL OR "critical" IS NULL;

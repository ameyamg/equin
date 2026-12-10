-- Custom SQL migration file, put your code below! --
-- migration: 20261210_090526__backfill_task_mandate_chain --
-- Every existing task's mandate chain (each task stating a mandate from its
-- tree's top down, outermost first) and whether it states its own: the same
-- derivation as tasks-core's writeEffective, which keeps both from here on.
-- Idempotent: a row already holding its value is left alone.
WITH RECURSIVE down(id, chain) AS (
  SELECT t.id, jsonb_build_array(t.id)
    FROM "tasks" t WHERE t.folder_id IS NULL
  UNION ALL
  SELECT c.id,
         CASE WHEN c.mandate_ref IS NULL THEN d.chain
              ELSE d.chain || jsonb_build_array(c.id) END
    FROM "tasks" c JOIN down d ON c.folder_id = d.id
)
UPDATE "tasks_ext_mandate" e
   SET chain = down.chain, stated = (e.source_task_id = e.parent_id)
  FROM down
 WHERE down.id = e.parent_id
   AND (e.chain, e.stated) IS DISTINCT FROM (down.chain, e.source_task_id = e.parent_id);

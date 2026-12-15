-- Custom SQL migration file, put your code below! --
-- migration: 20261214_192148__jukebox_queue_source --
-- The Jukebox queue's "Playing from" name becomes a source: the name and the
-- view it was started from. A queue started before has no known view (href null).
UPDATE jukebox_playback
   SET queue = (queue - 'scope') || jsonb_build_object(
         'source',
         CASE WHEN jsonb_typeof(queue -> 'scope') = 'string'
              THEN jsonb_build_object('name', queue -> 'scope', 'href', NULL)
              ELSE 'null'::jsonb
         END)
 WHERE queue ? 'scope';

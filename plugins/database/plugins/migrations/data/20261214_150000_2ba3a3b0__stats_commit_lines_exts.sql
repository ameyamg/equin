-- Custom SQL migration file, put your code below! --
-- migration: 20261214_150000__stats_commit_lines_exts --

-- Stats commit lines: each file's extension, derived once instead of on
-- every read (report-1797259472-zof37n). Runs after the expand (`exts`
-- exists, nullable) and before the contract sets it NOT NULL. The rule is
-- the read's former SQL, kept here verbatim; new commits get it from
-- `extOf` (stats/commits machine/internal/line-store.ts), checked equal
-- on main's paths. Idempotent: it runs twice (boot, then again before the
-- deferred contract), and only fills rows still missing it.
UPDATE stats_commit_lines c
   SET exts = ARRAY(
     SELECT coalesce(
              lower(substring(
                regexp_replace(regexp_replace(u.path, '\{[^{}]* => ([^{}]*)\}', '\1'), '^.* => ', '')
                from '\.[^./]*$')),
              '(none)')
       FROM unnest(c.paths) WITH ORDINALITY AS u(path, i)
      ORDER BY u.i)::text[]
 WHERE c.exts IS NULL;

# Main's database onto the declared locale (builtin `C.UTF-8`) — plan, rehearsal, swap

Decision D40 (dec-1796305243-hjo6ik), planning task task-1796305213-9llfh3.
Status: the code side has landed; **the swap on main waits for the user's
second approval**. Nothing here has been run on main.

## The problem

- Main's database `singularity` is the only one of 287 on libc `en_US.UTF-8`.
  Every other one is libc `C`. Main kept that locale from its 2026-05 import
  off a system Postgres.
- Text sorts on main are 4–14× slower (task-1796304918-h35uck). The boot step
  `onReadyBlocking:database` goes over its 500 ms budget most evenings, up to
  1,343 ms, and the rollup scan's text sorts are its biggest part.
- The live layer assumes `C` in SQL and in memory: byte order, and case folded
  on A–Z only. On main that assumption is false.

## Target: builtin provider, locale `C` — not `C.UTF-8`

The supervisor recommended builtin `C.UTF-8`. Verified, and changed on one
point:

- **Builtin provider: kept.** It is Postgres's own code, versioned with
  Postgres. An OS update cannot change its order, and so cannot corrupt text
  indexes, which libc `en_US` can.
- **Locale `C`, not `C.UTF-8`.** Both sort in byte order and take the same fast
  path. But `C.UTF-8` folds Unicode case in SQL (`lower('É') = 'é'`, `ILIKE`),
  while the live filter's in-memory twin folds A–Z only
  (`filter/core/internal/scalars.ts` `asciiLower`, pinned by
  `filter/server/internal/parity.test.ts`). `C.UTF-8` would keep SQL and
  memory disagreeing on accented text, which main does today.
  - Unicode case folding stays possible later, as one change made on both
    sides at once.
  - Postgres documents builtin `C` as behaving like libc `C`, so every
    existing worktree database already has these semantics.
- **libc `LC_COLLATE` / `LC_CTYPE` = `C`.** It exists on every OS. On PG 18,
  full-text search's parser still reads libc ctype.

Human-language order (accents beside their letter, case-insensitive) is not the
database default. Where a list needs it, that is a live-layer feature to add:
the sort key, the keyset seek and the in-memory twin would all need the
collation. A bare `COLLATE "und-x-icu"` on one ORDER BY would page wrongly,
because the seek predicate would still compare in `C`. Filed as a follow-up.

## What changes for people on main

The same lists, in the order every worktree already shows:

- **Text sorts become byte order** (`Zebra` before `apple`, `École` after `zoo`):
  - by default: supervisor role names, Mail labels, site-feed destinations,
    test paths, backlinks and instruction pages by title;
  - when the user picks a text sort: page and task titles, Sonata titles and
    composers, runs, reports, events, jobs.
- **Case-insensitive filters** (`contains`, `eqCi`) stop matching `É` against
  `é`. Today the SQL path matches them and the in-memory path does not.
- **Full-text search** (`search_documents.tsv`, recomputed on restore):
  - Accented words index the same (`café`, `été`).
  - Tokens around non-ASCII punctuation next to numbers differ: `→`, `—`, `–`,
    `×`, `…` become tokens, and `1–2` stays one token. That is 1,303 lexemes
    only after and 572 only before, out of about 110k (rehearsal measure).
    Worktrees already index this way.
- **Nothing else.** Row data is byte-identical.

## Code side (landed)

- `database/core` `DATABASE_LOCALE` is stated by every creator:
  - `createDatabaseSql(name)`: the base database, `ensureDatabase` (test
    pool, compositions, release host), forks, the migrations check's scratch
    database;
  - `INITDB_LOCALE_ARGS`: the start script, the smoke test, the major
    upgrade's new cluster.
- **Boot assert.** The machine driver's readiness probe reads the database's
  collation in the same round trip. A database without `C` semantics fails its
  boot. Main (the host singleton) logs a warning instead, until the swap.
- **`./equin db relocale [target] [--revert | --drop-backup] [--main]`**, in
  `database/admin`'s `relocale.ts`:
  1. Hold the backend through the gateway; the held page names the reason.
  2. Pause the database in PgBouncer.
  3. End stragglers and rename the original away, to
     `rl_<hash>__relocale_old`.
     - At once, an empty **placeholder** takes the name and refuses every
       connection. Whatever ensures the name exists meanwhile (the cluster
       start's base database, a deploy's `ensureDatabase`) creates nothing,
       and whatever dials it fails loudly.
     - At the swap, the placeholder is dropped only if it is still this
       move's (its oid).
  4. `pg_dump -Fd -j8`, create the copy (`createDatabaseSql`),
     `pg_restore -j8 --exit-on-error`, and copy the database-level settings.
  5. `vacuumdb --analyze-only`.
  6. Compare every table: row count, plus an order-free hash of `to_jsonb(row)`
     with generated columns left out.
  7. Rename the copy in, resume PgBouncer, and deploy-start the backend.
  - **Failure:** any failure before step 7 puts the original back under its
    name first, then drops the placeholder and the copy. Each step runs even
    if another failed, and a failed put-back is reported alongside the error.
    The move never drops the original.
  - **`--drop-backup` refuses** unless the name is a moved database: on the
    declared locale, accepting connections, with as many tables as the
    original. *Changed 2026-12-14:* a table count stops matching after the
    first migration, so it refused main's drop a week on. The move now stamps
    the kept original's database comment, once the verify passed, with the oid
    of the copy taking the name (a rename keeps it). `--drop-backup` requires
    that stamp and that the database under the name has that oid, plus the
    locale and connection checks; today's schema is not compared.
  - **Verify** runs under a 30 min statement bound, not the 60 s default.
  - **`--revert`** can be re-run if it stopped half-way.
  - **Reviewed** by an independent agent. Its four findings are fixed: the
    placeholder, the put-back order, the `--drop-backup` check and the verify
    bound. So are its minor ones: a list-valued database setting is refused
    loudly, partitioned parents are not hashed twice, and `--revert` is
    re-runnable.
  - **Refusals:** a database with an ACL, a comment or another owner (none on
    main), and main's name without `--main`.

## Rehearsal (measured 2026-12-05, client under darwinbg)

| Run | Source | Hold | Dump | Restore | Analyze | Verify | Publish | Restart | Total offline |
|---|---|---|---|---|---|---|---|---|---|
| Snapshot dump of main → builtin `C` copy (main only read) | 2.0 GB | – | 23.2 s | 10.7 s | 2.1 s | – | – | – | – |
| `db relocale` on a full copy of main, restored onto `en_US.UTF-8` | 1.3 GB | 0.0 s | 24.6 s | 11.5 s | 0.4 s | 22.1 s | 0.0 s | – | 58.7 s |
| `db relocale` on this worktree's database (libc C, registered backend) | ~0.5 GB | 1.9 s | 8.1 s | 3.6 s | 0.4 s | 5.6 s | 0.0 s | 3.8 s | 23.6 s |
| `--revert` of the full copy | – | – | – | – | – | – | – | – | 0.6 s |
| After the review fixes: `db relocale` on an `en_US` copy of this worktree's database | ~0.5 GB | – | – | – | – | 8.7 s | 0.8 s | – | 24.8 s |

- **Paths tested after the fixes,** on a small `en_US` database with a
  database setting: move → `--revert` → move → `--drop-backup`. The order went
  `apple < École < Zebra < zoo` → `Zebra < apple < zoo < École` and back, and
  the setting was carried both ways.
- **Rows:** 343 tables and 2,406,324 rows are identical under the JSON hash.
  - Recomputed under the new locale and not compared:
    `search_documents.tsv`, `notifications.state_tone`, `job_runs.id`, and
    graphile's `is_available`.
  - A first comparison by `r::text` flagged 4 more tables (`places`,
    `sonata_songs`, …). They were false alarms: record output quotes text
    using libc `isspace`, which differs between locales. The JSON hash shows
    those tables identical.
- **Size:** the copy is 1.3 GB against 2.0 GB on main, because the restore
  drops the bloat.
- **Sorts** (server execution time, median of 5, main → builtin `C` copy):

  | Sort | Rows | Main | Copy | Faster |
  |---|---|---|---|---|
  | `tasks` by id | 10,654 | 31.6 ms | 4.8 ms | 6.6× |
  | `conversations` by id | 9,856 | 24.4 ms | 3.4 ms | 7.2× |
  | `page_blocks` by (page_id, id) | 28,001 | 66.0 ms | 14.3 ms | 4.6× |

**Expected downtime for main:** about 60 s of data window, plus main's backend
boot after the deploy start. These are upper bounds: the client tools ran at
background priority here. Main's dump reads 2.0 GB with bloat, which the
snapshot rehearsal measured at the same ~23 s.

## The swap on main (needs the user's approval; not run)

From main's checkout, once this code is on main:

1. **Check before starting:**
   - no deploy is in flight (`./equin await main-deploy` settled);
   - more than 3 GB free on the data volume;
   - `query_db` (equin): `select datlocprovider, datcollate from pg_database
     where datname = 'singularity'` returns `c | en_US.UTF-8`.
2. **Run** `./equin db relocale singularity --main`.
   - It prints each step's time and the comparison, then restarts main's
     backend.
   - On any failure it has already put `singularity` back and restarted main.
     Read the error; nothing is lost.
3. **Verify:**
   - `query_db`: `singularity` reads `b | C | C`;
   - main's boot log has no `sorts text by` warning;
   - `onReadyBlocking:database` timing in the next boot-budget samples;
   - main loads (agents list, a page, Mail).
4. **Keep the original** as `rl_<hash>__relocale_old` (its name is printed).
   - **Rollback**, while it is kept: `./equin db relocale singularity --main
     --revert`. It takes about 1 s plus main's restart. Every write made since
     the swap is LOST.
   - **After a week** of normal use: `./equin db relocale singularity --main
     --drop-backup`.
5. **Follow-up push:** delete the host-singleton warning branch in
   `pg-driver.ts`'s `assertCollation`, so main also fails boot on drift.
   Done 2026-12-13 (task-1796484725-evkv67): main ran on builtin `C.UTF-8`
   from 2026-12-06 21:26 UTC with no collation report.

## Follow-ups

- Make the collation assert strict on main once the swap is done (step 5).
- Human-language order for lists people read: a live-layer sort-key feature
  (SQL `COLLATE`, seek predicate and in-memory comparator together). It is not
  a per-query `COLLATE`.
- Existing libc-`C` databases (worktree forks, the persistent test pool) keep
  `C` semantics and age out. Nothing to do.

## 2026-12-06 update: the target is builtin `C.UTF-8` (task-1796571304)

The user's answer on D40: SQL and memory disagreeing on `É`/`é` under
`C.UTF-8` "looks like a bug — C.UTF-8 should be the target, and the two should
always agree structurally". Done that way:

- **Case folding is the filter's, stated, never the database's.** `eqCi` /
  `contains` render `lower(T COLLATE "pg_c_utf8") = / LIKE lower(P COLLATE
  "pg_c_utf8")` (not `ILIKE`); memory runs `foldCase`, a table GENERATED from
  that same `lower()` over every code point
  (`network/live/filter`'s `case-fold.ts`, `scripts/gen-case-fold-table.ts`;
  1,460 mappings, Postgres 18.7, Unicode 16.0). The parity suite compares the
  whole range with the running cluster, so a Postgres whose Unicode tables move
  fails there. The A–Z-only fold (`asciiLower`) and the test pinning it are gone.
  - Because the SQL states its collation, every database answers the same:
    main's en_US today, worktrees on builtin `C`, PGlite (PG 18.6, same table —
    checked by the reviewer), and `C.UTF-8` after the swap. PGlite's default `C`
    already folded `É` in `lower()`, so the browser composition disagreed
    before this change.
  - Operands Postgres cannot store (NUL, a lone UTF-16 surrogate) are refused
    by the codec, the only inputs that could still answer differently.
- **Order** stays code point (byte) order: `C.UTF-8` and `C` sort alike. The
  boot check is now `sortsByCodePoint` (builtin `C.UTF-8` or `C`, libc `C` /
  `POSIX`): **existing worktree databases need no conversion** (every live read
  answers alike on them); `./equin db relocale <namespace>` moves one if wanted,
  and new forks get `C.UTF-8`.
- `DATABASE_LOCALE.builtinLocale = "C.UTF-8"`: `createDatabaseSql` (forks,
  `ensureDatabase`, base, scratch), `INITDB_LOCALE_ARGS`, relocale's target and
  its `--drop-backup` check.

### Rehearsal on a full copy of main (2026-12-06)

Snapshot `pg_dump -Fd -j8` of main (31 s, read only) restored (13 s) into
`relocale-rehearsal` on libc `en_US.UTF-8`, then `./equin db relocale
relocale-rehearsal` (client at background priority, so upper bounds):

| Step | Time |
|---|---|
| hold, rename-away | 0.0 s |
| dump | 29.4 s |
| restore | 17.8 s |
| analyze | 0.9 s |
| verify | 21.9 s |
| publish | 0.2 s |
| **offline in total** | **70.4 s** |
| `--revert` | 0.6 s |

**Rows:** 350 tables, 2,479,994 rows identical (JSON hash); recomputed, not
compared: `search_documents.tsv`, `notifications.state_tone`, `job_runs.id`,
graphile's `is_available`. The rehearsal databases were dropped afterwards.

**Sorts** (server execution time, median of 5, a forced Sort node, same data):

| Sort | Rows | main (live, en_US) | copy en_US | copy `C.UTF-8` | `COLLATE "C"` |
|---|---|---|---|---|---|
| tasks by id | 10,711 | 4.5 ms | 4.9 ms | 4.4 ms | 4.3 ms |
| conversations by id | 9,914 | 4.3 ms | 4.1 ms | 3.2 ms | 3.2 ms |
| page_blocks by (page_id, id) | 28,277 | 116.0 ms | 113.6 ms | 31.4 ms | 29.8 ms |
| tasks by title | 10,711 | 62.0 ms | 58.2 ms | 5.4 ms | 5.2 ms |
| conversations by title | 9,914 | 49.2 ms | 48.7 ms | 4.5 ms | 3.0 ms |

`C.UTF-8` sorts as fast as `C` (same code path). Short ASCII ids gain little
(en_US's abbreviated keys are cheap there); natural-text sorts gain 9–11×,
composite ones 3.7×. The 2026-12-05 figures (31.6 → 4.8 ms for tasks by id)
measured a sort the planner could also serve from an index; these force a Sort
node on every side.

### What people see change on main

At this push (before the swap), on every database: case-insensitive filters
(`contains`, "is" on text) match `É` with `é` and every other Unicode case
pair, in SQL and in memory alike — main's SQL already did, its in-memory
re-checks (optimistic row overlay, local residuals) now agree; worktrees'
SQL folded A–Z only before.

At the swap:

- Text sorts become code-point order (`Zebra` before `apple`, `École` after
  `zoo`) — the lists listed under "What changes for people on main" above.
- Full-text search lowercases by the builtin provider: `École` indexes as
  `école` (as en_US does today; a builtin `C` database would have kept
  `École`). Tokens around non-ASCII punctuation next to digits shift as
  measured above.
- Hand-written `lower()` / `upper()` in SQL keep folding Unicode (en_US did
  too); `supervisor_roles`' unique `lower(name)` index: 9 names, all ASCII,
  no collision.

### The swap (needs the user's approval; not run)

Unchanged from "The swap on main" above, with the target read `b | C.UTF-8`:

1. Before: no deploy in flight (`./equin await main-deploy` settled), > 3 GB
   free, `select datlocprovider, datcollate from pg_database where datname =
   'singularity'` → `c | en_US.UTF-8`.
2. From main's checkout: **`./equin db relocale singularity --main`** (~70 s
   offline plus main's restart; any failure puts the original back).
3. Verify: `select datlocprovider, datlocale from pg_database where datname =
   'singularity'` → `b | C.UTF-8`; no `sorts text by` warning in main's boot
   log; main loads.
4. Rollback while the original is kept: `./equin db relocale singularity
   --main --revert` (~1 s plus restart; writes since the swap are lost). After
   a week: `--drop-backup`, then task-1796484725-evkv67 (strict boot check).
5. **Main's D44 backup has no stamp** (stamps came after it). It was checked by
   hand on 2026-12-14, read-only: `singularity` is oid 296392616, builtin
   `C.UTF-8`, created 2026-12-06 21:26:35 UTC (the D44 swap).
   `rl_0b7e063a4a58__relocale_old` is oid 123135, libc `en_US.UTF-8`, with no
   comment. To drop it, first confirm that `singularity` still has that oid
   (`SELECT oid FROM pg_database WHERE datname = 'singularity'`). Then write
   the stamp the move would have written, on the durable cluster (socket
   `~/.equin/postgres/socket`, port 5433, database `postgres`, with the
   vendored `psql`):
   `COMMENT ON DATABASE "rl_0b7e063a4a58__relocale_old" IS '{"relocaleVerified":1,"of":"singularity","movedOid":296392616,"tables":0,"rows":0,"verifiedAt":"2026-12-06T21:26:00Z"}'`
   (tables/rows 0: the D44 run's counts were not recorded). Then run
   `./equin db relocale singularity --main --drop-backup`.

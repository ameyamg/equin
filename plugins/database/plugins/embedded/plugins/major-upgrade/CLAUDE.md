# major-upgrade

Moves the embedded cluster's data dir to the PostgreSQL major main declares: `data-pg<from>` → `data-pg<to>`, the pointer (`postgres/current`) swapped at the commit. Design: `research/2026-11-30-global-postgres-major-upgrade.md` §5 and its "P0 measurements", with the user's decision D2 (dec-1796059544-ddgp9t): a parallel clone plus `pg_upgrade --swap` on the clone, parallel fixups, downtime stated from the database count.

**Who runs it** (P6, task-1796054242-kywzk5):

- **Main's convergence run**, after its gateway follow, under the deploy lock: `./equin db upgrade --unattended` from the slot main now serves (`framework/cli/build`'s `converge.ts`, `upgradeDatabase`), its verdict recorded in the run's `deploy-run.json` (`build/converge`, the `database` step) — what `./equin await main-deploy` answers and what wakes an update's conversation on `pg-major-upgrade-failed` (`upstream`). So every clone upgrades at the first convergence after it lands a release that declares the new major.
- **A release host's boot** (`infra/launcher`'s `bin/launch.ts` → its `cli` barrel): before the gateway starts, `upgradeReleaseClusterAtBoot` (`machine/internal/release-host.ts`) starts the old cluster on the bundle's `pg-prev/`, runs the same unattended upgrade with a control that holds nothing (nothing runs yet) and sides read from the bundle (`pg/`, `pg-prev/`, the vendored client tools), and leaves the cluster on whichever major it ended on.
- **By hand**: `./equin db upgrade [--check | --retry | --revert]`.

`runUnattended` (`machine/internal/unattended.ts`) is what both triggers run: finish an earlier window's work, run a due upgrade, and report a blocked plan once per reason (`postgres/upgrade-blocked.json` keeps the reason; a block standing for weeks is one report, not one per convergence; a failure mark's block files nothing — its report was filed with the mark).

## The shape

- `core/` — pure: the plan (`planMajorUpgrade`: `current` | `blocked { why }` | `upgrade { from, to, mode, jobs, databases, estimateSeconds }`), the window estimate, the status record and failure mark schemas, the interrupted-window decision (`recoveryFor`), the fixup contract (`defineMajorUpgradeFixup`) and the `pg-major-upgrade-failed` report payload.
- `machine/` — the upgrader: facts, binaries, the window, rollback, recovery, revert, analyze, and the daily retention job. Host-only (fs, spawn, pg). Everything it acts on comes in an `UpgradeHost`: the cluster's dir and socket, a `ClusterControl` (the gateway's on a desktop: `gatewayControl`), the fixups, where to say and report. A release host (P6) or a test passes its own.
- `server/` — the `pg-major-upgrade-failed` report kind.

## The plan

From the facts (`planUpgrade` gathers them; `planMajorUpgrade` decides):

- `current`: no cluster yet, or the cluster's `PG_VERSION` is the declared major.
- `blocked`: a failure mark stands (`postgres/upgrade-failed.json` — a failed or reverted upgrade; only `--retry` clears it), the gap is more than one major (main declares binaries for `PG_MAJOR` and `PG_MAJOR − 1` only), a tool is missing on either side (pg_upgrade's `check_bin_dir()` set), the cluster is newer than main, or the disk is too full.
- Copy mode: `clone` when one file clones in the data dir's filesystem (`cp -c` on APFS, `cp --reflink=always` elsewhere — probed, never guessed from the fs name), needing `max(1 GB, 10 % of the data)` free; else `copy`, needing the data's size × 1.2.
- The estimate (`estimateWindowSeconds`): 30 s + 2 s per database (+ the byte copy at 300 MB/s). P0 measured the upgrade's own steps at 135 s for main's 79 databases and ~5 s for one; the estimate errs long. The held page says it: "Migrating PostgreSQL 18 → 19 (about 3 minutes)".

## The steps

`runUpgrade`, under the upgrader's own flock (`postgres/upgrade.lock`; the cluster's lifecycle lock is taken only while the cluster is down — a live check holding it would fail every start the gateway's watchdog runs):

1. **Unfinished work first.** A status `upgrading` found with the upgrade lock free (a crash inside a window): the pointer on the new cluster → it committed: start it, rerun the fixups, restart the backends it recorded. On the old one → clean up (stopping any postmaster pg_upgrade left in the throwaway dirs), bring the old cluster and the backends back, close the record, and retry once; a second interruption fails (mark + report). A `committed` status with fixups `failed` or backends in `pendingRestart` → rerun / restart them.
2. **Pre-check, live, no downtime:** requires the old cluster running (its `postmaster.pid` — without one pg_upgrade would start it itself, beside the watchdog); `initdb` the new cluster into `data-pg<to>.partial` (the start script's flags), `pg_upgrade --check --swap` against it. A failure is marked and reported; nothing went down. `--check` alone is refused while a window is open or interrupted.
3. **The window** (`runWindow`), each step written to `postgres/upgrade-status.json` before it runs:
   - `hold-backends` — every backend not idle, and main always, held through the gateway with the reason (the held page shows it), each recorded in the status AS it is held. Idle backends are not held: one cold-started mid-window waits for the database (a missing socket is transient to `awaitDbReady`), while holding it would leave it held after the window. Central is pinned and never held.
   - `hold-services` — postgres and pgbouncer's watchdogs stood down.
   - `stop` — the lifecycle lock, then `pg_ctl stop -m fast` on the old binaries.
   - `copy` — `data-pg<from>` cloned into `data-pg<from>.upgrade-copy`, one `cp` per top-level entry and per `base/<oid>` dir, `jobs` at once.
   - `pg-upgrade` — `pg_upgrade --swap --jobs <cores>` from the COPY into `.partial`, each side's bin dir assembled from its server package and its client tools (symlinks), its postmasters on a private short socket dir and private ports. `--swap` moves the copy's files; `data-pg<from>` is never modified — it is the rollback.
   - `install` — `.partial` must hold the major its binaries run; renamed to `data-pg<to>`.
   - `commit` — the pointer swapped; the lifecycle lock let go.
   - `start` — the services released: the start script starts the new cluster on the declared binaries.
   - `fixups` — every collected fixup whose major the upgrade crosses, on every connectable database, `jobs` databases at once. A failure does NOT roll back (below): the status records `fixups: "failed"`, the report is filed, and the next run reruns them on the live cluster.
   - `restart-backends` — the status turns `committed` (`oldDirDeleteAfter` = now + 30 days, `pendingRestart` = the held backends), each gets a deploy start, then `pendingRestart` is cleared. A restart that fails is thrown with the rest still recorded; the next run restarts them.
4. **Analyze**, with the app back: `vacuumdb --all --analyze-in-stages --missing-stats-only`, then `--analyze-only`. Run by main's backend, not by the window's caller (which holds a deploy or a boot): the window commits `analyze: "pending"`, and main's boot (it is restarted by the window) queues `major-upgrade.analyze` while the status says `pending` or `running` (`machine/internal/analyze-job.ts`, the `major-upgrade.analyze-after-upgrade` warm-up). A restart mid-pass runs it again at the next boot.

**A failure up to `start` rolls back** (`rollBack`); each step runs only once the one before held, so nothing is deleted on a guess. After the commit: hold the services again, take the lifecycle lock, stop the new postmaster, point back at `data-pg<from>` and read the pointer back — only then is `data-pg<to>` removed; a step that fails leaves the install on the new major (`onMajor` in the outcome and the report). Then the throwaway dirs, the services and the backends, the mark, the `failed` status and the report (`stillServing: false` when the cluster could not be started — equin is down). **From `fixups` on it goes forward only:** once the new cluster is up, central and a cold-started idle backend may have written to it, so going back would lose writes.

## Revert and retention

- `--revert` (`revertUpgrade`): while the old dir is kept, hold everything, stop the new cluster, point back at `data-pg<from>`, move the new one aside (`data-pg<to>.reverted-<epoch ms>`), start the old one. **Every write since the upgrade is lost**, and the command says so. A failure before the pointer moved starts the new cluster and the backends again, then throws. It writes the failure mark (`step: "reverted"`), so the next run does not upgrade again on its own.
- `major-upgrade.old-dir-retention` (daily, main only): deletes the old dir once `oldDirDeleteAfter` has passed and the pointer is not on it, and every `*.reverted-<epoch ms>` dir 30 days after its stamp (read from the name, so a later status does not hide one). A date passing has no change signal, so it is a scheduled job.

## Fixups: `pg-upgrade-fixup/`

What pg_upgrade cannot carry over is declared by the plugin that owns it, in its own `pg-upgrade-fixup/index.ts` (default export: one `defineMajorUpgradeFixup` or an array), collected at build time (`core/collected-dir.ts` → `core/pg-upgrade-fixup.generated.ts`, read by `declaredFixups()`, strict). The upgrader names no contributor. A fixup is idempotent, runs per database with a `FixupSession` (plain statements), and checks for its own tables. The first is `search/engine`'s: 19's full-text search classifies characters by the locale provider, so `search_documents.tsv` (stored generated) is recomputed by `ALTER COLUMN tsv SET EXPRESSION AS (<its own expression, read from the catalog>)` — a table rewrite that also rebuilds the GIN index, with no row trigger firing.

## Visibility

- **The Database cluster row** (`web/`, the health report): from the `major-upgrade.cluster-status` live value (`core/internal/cluster-status.ts`, served by `machine/internal/cluster-status-served.ts` — the cluster's major, the declared one and the three records, the files followed while a tab reads it: no polling). Info and pulsing while a window is open (its step); attention after a failure (the step, `--retry`) or a block (why, `--check`); info for 30 days after an upgrade (the old data kept until …, pulsing while the statistics pass runs) or while an upgrade is pending; ok otherwise.
- **The held page**: every held backend's page — a fresh load and an already-open tab — says "Migrating PostgreSQL 18 → 19 (about 3 minutes)" (`migratingReason`; `gateway/held_page.go`).
- **The update notice** (`upstream`): when the release a clone is behind declares a newer major than its cluster (its `pg-major.json`, read at the release tag — `database/embedded`'s `PG_MAJOR_DECLARATION_PATH`), the out-of-date row and the reminder add "This update moves your database to PostgreSQL 19 (about 3 minutes offline)." (`upgradeNoticeFor`: the same estimate as the plan).

## Pruning before the window

The window costs ~2 s per database, so fewer databases is a shorter window (D2). The forks of finished attempts are already dropped by main's hourly reaper (`debug/worktree-cleanup`, `classifyFinishedDatabase`) — on 2026-12-02 none were left on main's cluster; every remaining database belonged to a live attempt, a served composition, the test pool or main. Running that reaper right before the window is NOT done yet: the convergence run is a CLI process with no way to run main's supervised reap and wait for its end (a follow-up task tracks it). Until then the window relies on the hourly tick.

## Tests

`core/internal/plan.test.ts` — every branch of the plan, the estimate, `recoveryFor`, `fixupsFor`. `machine/internal/upgrade.test.ts` — end to end on throwaway clusters with the declared binaries and the real `pg_upgrade --swap`: a failure injected at each step up to `start` (`UpgradeHost.failAt`) rolls back to the old cluster with its data, writes the mark, files the report and lets everything go; a failed fixup goes forward and is rerun; then the upgrade itself (every database, the search fixup, the old dir's files untouched), an interrupted window after and before the commit, `--revert` and the retention sweep. Until the 19 bump both sides are 18; the test names the new side 19 (see its header).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The health report's Database cluster row: the embedded cluster's PostgreSQL major, info and pulsing while a major upgrade's window is open (its step), attention after a failed or blocked upgrade (why, and the --retry / --check to run), info for 30 days after an upgrade (the old major's data kept until …, pulsing while the statistics pass runs) or while an upgrade is pending, ok otherwise. The pg-major-upgrade-failed report kind: filed through the report outbox by whatever ran the PostgreSQL major upgrader when its window failed and rolled back (still on the old major, or down when the rollback could not start it) or the upgrade is blocked.
- Web:
  - Contributes: `HealthReport.Row` "Database cluster"
  - Uses:
    - `fields/date/format.useDateFormatter`
    - `network/live.useLive`
    - `shell/health-report.HealthReport`
    - `shell/health-report.HealthStatus`
    - `shell/health-report.ownFailure`
- Server:
  - Contributes:
    - `report-kind` "pg-major-upgrade-failed"
    - `resource.declare` "major-upgrade.cluster-status"
  - Uses: `reports.ReportKind`
  - Resources: `major-upgrade.cluster-status` (push, notified, whole: the backends one window held on this machine — the running worktrees, a few dozen at most; recorded whole so every one is restarted)
- Machine:
  - Uses: `network/live.serveValue`
  - Exports (types):
    - `BootUpgradeDue`
    - `CheckOutcome`
    - `ClusterControl`
    - `PlannedUpgrade`
    - `ReleaseBundlePg`
    - `ResolvedSides`
    - `ResolveSides`
    - `RevertOutcome`
    - `UnattendedOutcome`
    - `UpgradeHost`
    - `UpgradeNotice`
    - `UpgradeOptions`
    - `UpgradeOutcome`
    - `UpgradePaths`
    - `UpgradeSide`
    - `WindowOutcome`
  - Exports (values):
    - `analyzeAfterUpgrade`
    - `bootUpgradeDue`
    - `checkUpgrade`
    - `declaredFixups`
    - `gatewayControl`
    - `migratingReason`
    - `planUpgrade`
    - `readBlocked`
    - `readFailureMark`
    - `readStatus`
    - `releaseBootControl`
    - `releaseBundleSides`
    - `resolveDeclaredSides`
    - `retryUpgrade`
    - `revertUpgrade`
    - `runUnattended`
    - `runUpgrade`
    - `sweepRetainedDirs`
    - `upgradeNoticeFor`
    - `upgradePaths`
    - `upgradeReleaseClusterAtBoot`
  - Register:
    - `defineJob('major-upgrade.old-dir-retention')`
    - `defineJob('major-upgrade.analyze')`
    - `defineWarmup('major-upgrade.analyze-after-upgrade')`
    - `defineFileWatcher('major-upgrade.cluster-status')`
- Core:
  - Uses:
    - `framework/tooling/collected-dir.defineCollectedDir`
    - `network/live.liveValue`
    - `packages/list-bound.wholeList`
  - Exports (types):
    - `ClusterStatus`
    - `CopyMode`
    - `FailureMark`
    - `FixupSession`
    - `MajorUpgradeFixup`
    - `PgMajorUpgradeFailed`
    - `PlanFacts`
    - `Recovery`
    - `UpgradeBlocked`
    - `UpgradePlan`
    - `UpgradeStatus`
    - `UpgradeStep`
  - Exports (values):
    - `cloneSpaceNeeded`
    - `clusterStatus`
    - `ClusterStatusSchema`
    - `COMMIT_STEP`
    - `copySpaceNeeded`
    - `defineMajorUpgradeFixup`
    - `describeDowntime`
    - `describeUpgradeFailure`
    - `estimateWindowSeconds`
    - `FailureMarkSchema`
    - `fixupsFor`
    - `formatBytes`
    - `isBeforeCommit`
    - `isMajorUpgradeFixup`
    - `MAX_WINDOW_ATTEMPTS`
    - `OLD_DIR_RETENTION_MS`
    - `PG_MAJOR_UPGRADE_FAILED_KIND`
    - `pgMajorUpgradeFailedReport`
    - `PgMajorUpgradeFailedSchema`
    - `planMajorUpgrade`
    - `recoveryFor`
    - `UPGRADE_STEPS`
    - `UpgradeBlockedSchema`
    - `UpgradeStatusSchema`
- Cross-plugin:
  - Imported by:
    - `framework/cli/db`
    - `infra/launcher`
    - `upstream`
- Exemptions:
  - Exempts itself from: `imperative-create-table-allowlisted` — `machine/internal/upgrade.test.ts` (sanctioned)

<!-- AUTOGENERATED:END -->

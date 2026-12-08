# pgbouncer

PgBouncer connection pooler for the embedded Postgres cluster. Fronts PG in transaction mode so worktree app pools share a smaller set of backend connections.

This plugin ships:

- The `@equin/pgbouncer-<platform>` binary as an optionalDependency in `package.json` so `bun install` lands the binary.
- `scripts/start.ts` — standalone lifecycle script that handles binary resolution, config generation, and pgbouncer spawn. Invoked by the gateway's generic service supervisor via `~/.equin/state/db-config/database.json`.
- The `pgbouncer` lockstep group (`package.json` `dependencyPolicy`) keeps the four platforms on one version, and its `wraps` reads the `pgbouncer_<x>_<y>_<z>` tags of github.com/pgbouncer/pgbouncer. The wrappers publish themselves: a daily run of github.com/equinai/pgbouncer-embedded's Build and Publish workflow builds and publishes every new PgBouncer tag, so there is no manual publish step. A wrapper version names the PgBouncer release it wraps and a rebuild count, in its patch number: PgBouncer X.Y.Z rebuild R is `X.Y.(Z*100+R)` (1.26.1 rebuild 1 = `1.26.101`; versions up to 1.26.1 are the release they name). `wraps.revisions` tells the npm updater so (`wrappedRelease`), and the whole wrapped release is compared. A change to the build ships without waiting for upstream: merge it in pgbouncer-embedded, then `gh workflow run "Build and Publish" -R equinai/pgbouncer-embedded -f version=<release> -f rebuild=<next>` (its README, "Patch-only rebuilds"). A PgBouncer release no `@equin/pgbouncer-*` release wraps yet is listed BLOCKED in the weekly upgrade task: the auto-publish has not caught up, so check its latest run, fix it and re-run.
- The `pgbouncer-binary` dependency (the `binary` child): an `infra/deps` `npmPackageCopy` of that package into `cache/deps/pgbouncer-binary/<identity>/`. The start script runs the copy main declares (it runs from main's checkout), never the checkout's `node_modules` (a `bun install` there replaced the binary under the running daemon, and the next start ran the new one silently), through `infra/deps` `startDaemonDep` (`scripts/daemon-binary.ts`): a version main lands runs from PgBouncer's next start; a start that fails on it stops what it launched and starts the last binary that started (holder `machine-pgbouncer`), marks the failed install so no later start retries it, and files a `daemon-binary-rollback` report. A reattach marks the running binary as that fallback. Only a fresh start resolves the binary (a reattach runs none). The upgrade that moves the package is gated by `scripts/smoke.ts` (the dependency's `smoke`: start it on a throwaway config and socket). A release keeps `PGBOUNCER_BIN`.
- `shared/` constants (PGBOUNCER_PORT, PGBOUNCER_SOCKET_DIR, config/log/pid paths) reused by the database client layer.

## Connection routing

| Caller | Path | Why |
|---|---|---|
| `app` / `app-background` (Drizzle app queries, one pool per lane) | PgBouncer socket (port 6432), as the lane's role | Most traffic; tx pooling reclaims budget |
| `adminPool`, graphile-worker, pg_dump/pg_restore | Direct PG socket (port 5433) | LISTEN/NOTIFY, advisory locks, subprocesses |

The **advisory locks** row now has a real consumer: `infra/jobs` holds a
session-scoped advisory lock per running job (see
[`jobs/CLAUDE.md`](../../../infra/plugins/jobs/CLAUDE.md)). Session state is the
whole mechanism there, so it must never be moved behind pgbouncer — in transaction
mode the lock would land on whichever backend served the statement and silently
vanish from the next one.

## One server pool per lane

PgBouncer pools by (database, user). Each app connection lane logs in as its own
role — the cluster user for `interactive`, `<cluster user>_background` for
`background` — so each database has one server pool per lane, and leaked or
blocked background connections cannot take the slots interactive work needs
(the 2026-11-03 `/home` outage). `PGBOUNCER_LANES` (`core/internal/lanes.ts`)
is the one table: per-database `pool_size`, cluster-wide
`max_user_connections`. The app sizes its lane pools from it
(`database#machine`). The role itself is created by the app's driver at boot.

The cluster budget is asserted at module load: the lanes' cluster caps plus
`DIRECT_SESSION_RESERVE` (the sessions that bypass PgBouncer: graphile, job
locks, LISTEN, admin) fit Postgres's `max_connections` minus its superuser
reserve. Past a lane's cap PgBouncer queues that lane rather than Postgres
refusing logins.

Design: [`research/2026-11-04-global-pgbouncer-pool-per-lane.md`](../../../../research/2026-11-04-global-pgbouncer-pool-per-lane.md).

## One PgBouncer per cluster

Each cluster (`database/embedded`'s durable and scratch, decision D46) has its own PgBouncer beside it (`pgbouncerLayout`): its config, userlist and pidfile in the cluster's directory, listening on the same `PGBOUNCER_PORT` number in the cluster's own socket dir (no new port), routing `*` to its own cluster only. The start script takes `--cluster durable|scratch` (absent = durable); the scratch one is the gateway's `pgbouncer-scratch` service, `optional` like its cluster.

Why not one PgBouncer routing by database name: PgBouncer names a database only literally, so the durable set would be a list kept in step with the catalog by every process that creates one, and each lane's `max_user_connections` would span two clusters. One per cluster keeps `* = <its cluster>` and budgets each cluster's lanes against that cluster alone — both have `MAX_CONNECTIONS`, so the same lane table fits both.

The scratch PgBouncer's start also makes the background lane's role exist on its cluster (`backgroundLaneRoleSql`, the statement the durable cluster's host-singleton boot runs): that cluster can be wiped and re-initialized under a running app. `convergePgbouncerConfig({ cluster })` converges either; the host singleton's boot converges both (the scratch one only once its start wrote a config).

## Config

PgBouncer uses a catch-all `* = host=<PG_SOCKET_DIR> port=5433` — any database name routes to the embedded cluster automatically. No SIGHUP needed on worktree create/destroy.

Config files (`pgbouncer.ini`, `userlist.txt`) at `~/.equin/postgres/` are rendered from the lane table (`renderPgbouncerConfig` in `core`, bound to this install's paths by `server`'s `pgbouncerConfigFiles`). Two writers, one rendering: the start script writes them before spawning a fresh daemon, and every backend's database driver calls `machine`'s `convergePgbouncerConfig` at boot — rewrite (atomically) only when the files differ from the rendering, then `SIGHUP` the running daemon (verified to be PgBouncer by its pid's command). The second is what applies a lane-table change: the gateway re-runs the start script only at its own start, and a reattached daemon keeps the config of its own start. With `auth_type = trust` the userlist is what lets a user log in at all: an unlisted user gets `"trust" authentication failed`.

## The fork-chain anchor

Every rendered config carries one database entry besides `*`: `fork_chain_anchor` (`FORK_CHAIN_ANCHOR` in `core`), `dbname=postgres` with a forced user, `pool_size=1 min_pool_size=1 server_lifetime=300`. With a forced user PgBouncer holds `min_pool_size` even with no client, and `server_lifetime` closes and replaces that connection every 5 min. No client ever connects to it.

Why: on macOS a forking parent's writes after each fork land in a chain of copy objects that its long-lived children (Postgres's checkpointer, io workers, walwriter, …, forked at startup, never exiting) read through, and the kernel collapses the chain only when a child that is in it exits: the levels forked during that child's life are merged and their page copies freed. Children that exit before the next fork (autovacuum workers, a test's short connection) never trigger it. The scratch cluster has nothing but those: on 2026-12-08, after 25 h, each of its startup children was at shadow depth 64k (the kernel reports at most 65535), holding ~9.7 GiB of page copies that no process's footprint shows, growing ~650 MB/h from ~140 forks a minute — mostly the autovacuum launcher's one worker per database per `autovacuum_naptime` over 107 databases. Reading one such process's regions (`proc_pidinfo(PROC_PIDREGIONINFO)`) cost 6–11 s of kernel CPU, which is what made the machine-usage fork-memory walk slow (report-1796172379-d4ts04). Main's durable cluster stayed at depth 85–540 only because its app's server connections live for minutes and then close: its depth falls back exactly when one exits. The anchor makes that collapse a property of the config rather than the traffic, for both clusters: the chain stays within the forks of one anchor lifetime.

Reproduction: fork a long-lived child, then fork-and-reap short children while dirtying a few pages: the long-lived child's `pri_shadow_depth` grows by one per fork and the host's anonymous pages (`vm_stat`) with it, released only when the long-lived child exits; with a holder child replaced every 300 forks the depth stays ~310.

## Socket buffers

Every socket PgBouncer has is a Unix socket, and on macOS a Unix stream
socket's send buffer is 8 KB — the sender's buffer bounds what is in flight —
so a backend read a large reply 8 KB per event-loop turn (768 KB: 97 reads,
15 s while a restarting backend's turns took 150 ms). Our build carries a
patch (`patches/0001-unix-socket-buffer.patch` in pgbouncer-embedded) that
applies `tcp_socket_buffer` to Unix sockets too, client-facing and towards
Postgres, and the rendered config sets it to `LOCAL_SOCKET_BUFFER_BYTES`
(1 MiB, `core/internal/socket-buffer.ts`, which says why that size); the app
pools raise their own end to the same number. An unpatched binary reads the
same key and applies it to no socket, so the config is valid for whichever
binary is pinned. Guard: the `pgbouncer:unix-socket-buffer` check
(`check/`) runs the declared binary with the rendered config between a fake
Postgres and a client that blocks its loop, and fails when a 768 KB reply
takes more than a few reads. Measurements and the upstream proposal:
[`research/2026-11-19-global-local-socket-buffers.md`](../../../../research/2026-11-19-global-local-socket-buffers.md).

## Lifecycle

The gateway supervisor starts PgBouncer after Postgres (service index 1 in `database.json`). The supervisor's watchdog probes the socket every 2s and attempts one restart on failure.

**Its log is the gateway's service channel**, `PGBOUNCER_LOG_FILE` = `logs/gateway/services/pgbouncer.log` (50 MB × 5), **written by PgBouncer itself**: the rendered config names it as `logfile`, and the start script runs PgBouncer daemonized (`-d`, no stdio). No pipe, and no process reading one, stands between it and its log: from 2026-11-17 to 11-30 its stdout/stderr went to a gateway log relay, a relay that died lost the log until PgBouncer restarted, and one that hung with its pipe open would have blocked every PgBouncer write — and with it every connection (`gateway/CLAUDE.md` → "A service that writes its own log"). The bound is the gateway's, not PgBouncer's (a file PgBouncer appended to for months reached 1.4 GB): past 50 MB the gateway's watchdog moves the file into the channel's backups and runs the start script with `--reopen-log`, which SIGHUPs the live PgBouncer (judged by its pidfile, as a stop is); PgBouncer reopens its `logfile` on SIGHUP. It writes `pgbouncer.pid`. A daemon that dies after `-d` returns fails the readiness wait, naming the log. The start script closes the relay fd an older gateway hands it.

The pre-relay `postgres/pgbouncer.log` is moved into that rotation (as the newest free backup) on a fresh start; until then it is a `debt` claim on the cluster's data dir (task-1793827129-t489g4). **A PgBouncer started before this change** (foreground, its stderr on a relay pipe) picks the `logfile` up when main's backend converges the config and SIGHUPs it, so until its next restart its lines land in the channel twice — once from its file, once through its old relay — and its stderr stays on that pipe.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: PgBouncer connection pooler for the embedded Postgres cluster: path constants for connection routing, and this machine's config rendered from the lane table (one server pool per connection lane).
- Load-bearing: yes
- Server:
  - Uses:
    - `database/embedded.MAX_CONNECTIONS`
    - `database/embedded.PG_USER`
    - `database/embedded.pgClusterLayout`
  - Exports (types): `PgbouncerLayout`
  - Exports (values):
    - `PGBOUNCER_LOG_FILE`
    - `PGBOUNCER_PORT`
    - `PGBOUNCER_SCRATCH_SERVICE_NAME`
    - `PGBOUNCER_SERVICE_NAME`
    - `PGBOUNCER_SOCKET_DIR`
    - `pgbouncerConfigFiles`
    - `pgbouncerLayout`
    - `pgbouncerPidFileUnder`
- Cross-plugin:
  - Imported by:
    - `database`
    - `database/embedded/major-upgrade`
    - `database/query-deadline`
    - `framework/cli/db`
    - `infra/launcher`
    - `infra/paths/root-migration`
- Exemptions:
  - Exempts itself from:
    - `boundaries/no-platform-api` — `shared/internal/paths.ts` (debt)
    - `check-thread-safety/no-blocking-check-work` — `check/internal/socket-buffer-probe.ts` (sanctioned)
- Machine:
  - Exports (types): `PgbouncerConvergence`
  - Exports (values): `convergePgbouncerConfig`
- Core:
  - Exports (types):
    - `PgbouncerConfigFiles`
    - `PgbouncerConfigInputs`
    - `PgbouncerLane`
    - `PgbouncerLaneSpec`
  - Exports (values):
    - `backgroundLaneRoleSql`
    - `FORK_CHAIN_ANCHOR`
    - `laneUser`
    - `LOCAL_SOCKET_BUFFER_BYTES`
    - `PGBOUNCER_LANES`
    - `renderPgbouncerConfig`
- Shared:
  - Exports (values):
    - `PGBOUNCER_CONFIG_FILE`
    - `PGBOUNCER_LEGACY_LOG_FILE`
    - `PGBOUNCER_LOG_FILE`
    - `PGBOUNCER_PID_FILE`
    - `PGBOUNCER_PORT`
    - `PGBOUNCER_SERVICE_NAME`
    - `PGBOUNCER_SOCKET_DIR`
    - `PGBOUNCER_USERLIST_FILE`
    - `pgbouncerPidFileUnder`
- Sub-plugins:
  - **`binary`** — The pgbouncer-binary dependency: an infra/deps package copy of this platform's @equin/pgbouncer package outside the checkout, run by PgBouncer's start script on the install main declares (falling…
  - **`publish-watch`** — Watches the daily Build and Publish workflow of equinai/pgbouncer-embedded on GitHub (GitHubEvents.Watch): a failed publish of the @equin/pgbouncer-* packages files a github-run-failed report — the…

<!-- AUTOGENERATED:END -->

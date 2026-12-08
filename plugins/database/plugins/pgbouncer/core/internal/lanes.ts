// One PgBouncer server pool per connection LANE. PgBouncer keys a pool by
// (database, user), and the catch-all `*` database entry cannot alias a
// database per lane without one config entry per worktree, so each lane logs in
// as its own role. The interactive lane is the cluster user itself; the
// background lane is a login role that runs every session as the cluster user
// (`ALTER ROLE … SET role`, created by the app's driver at boot), so ownership
// and privileges are the cluster user's while `session_user` — what
// `pg_stat_activity.usename` shows — names the lane.
//
// Why: on 2026-11-03 background connections lost to a deadline were abandoned
// (never closed, the rule then) and kept their PgBouncer server slots while
// they sat idle in a transaction. With one pool per database, 16 of them took
// every slot and `/home`'s `SELECT 1` queued forever. Lost connections are
// closed now, but a background lane can still fill its slots with work that is
// merely slow or blocked; with a pool per lane, that exhausts only the
// background pool — still loudly: its calls miss their deadline on the
// `app-background` pool. This is isolation, not headroom.
// See research/2026-11-04-global-pgbouncer-pool-per-lane.md.

import { LOCAL_SOCKET_BUFFER_BYTES } from "./socket-buffer";

export type PgbouncerLane = "interactive" | "background";

export interface PgbouncerLaneSpec {
  /** Appended to the cluster user to name the lane's login role. */
  readonly userSuffix: string;
  /**
   * Server connections per DATABASE for this lane — PgBouncer's per-user
   * `pool_size`, and also the size of the app's pool for the lane
   * (`database#machine` reads it from here, so the two cannot disagree).
   */
  readonly poolSize: number;
  /**
   * Server connections for this lane across EVERY database — PgBouncer's
   * `max_user_connections`. Past it PgBouncer queues the lane's clients rather
   * than letting Postgres refuse logins: the cluster budget below.
   */
  readonly clusterCap: number;
}

export const PGBOUNCER_LANES: Readonly<
  Record<PgbouncerLane, PgbouncerLaneSpec>
> = {
  interactive: { userSuffix: "", poolSize: 8, clusterCap: 160 },
  background: { userSuffix: "_background", poolSize: 10, clusterCap: 120 },
};

const LANES = Object.keys(PGBOUNCER_LANES) as PgbouncerLane[];

/** The login role a lane connects as, for a cluster user. */
export function laneUser(baseUser: string, lane: PgbouncerLane): string {
  return baseUser + PGBOUNCER_LANES[lane].userSuffix;
}

const PG_IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/**
 * The statement that makes the background lane's login role exist on a
 * cluster, run only where it is missing: LOGIN and a member of the cluster
 * user, with `role` defaulted to the cluster user — so every background
 * session runs as `current_user = <cluster user>` (the same ownership and
 * privileges as the interactive lane) while its `session_user`, what
 * `pg_stat_activity.usename` shows, names the lane. A role is a cluster-wide
 * object, so each cluster needs it once: the durable one's is made by the host
 * singleton's database driver at boot, the scratch one's by its PgBouncer's
 * start (the cluster can be re-initialized under a running app).
 */
export function backgroundLaneRoleSql(baseUser: string): string {
  const role = laneUser(baseUser, "background");
  for (const name of [baseUser, role]) {
    if (!PG_IDENTIFIER.test(name)) {
      throw new Error(
        `lane role ${JSON.stringify(name)} is not a plain Postgres identifier`,
      );
    }
  }
  return `DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
    CREATE ROLE "${role}" LOGIN;
  END IF;
  IF NOT pg_has_role('${role}', '${baseUser}', 'MEMBER') THEN
    GRANT "${baseUser}" TO "${role}";
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
    WHERE r.rolname = '${role}' AND s.setdatabase = 0 AND 'role=${baseUser}' = ANY (s.setconfig)
  ) THEN
    ALTER ROLE "${role}" SET role = '${baseUser}';
  END IF;
END $$`;
}

// ─── The cluster's connection budget ─────────────────────────
//
// Postgres's `max_connections` is shared by every worktree on the machine.
// PgBouncer's server connections are bounded per lane by `clusterCap`; what
// remains is for the sessions that bypass PgBouncer (graphile's runner and
// enqueue pools, job locks, the change-feed LISTEN, admin, schema-generation
// locks — at most ~32 per serving backend; 57 in use cluster-wide when this was
// sized). Postgres keeps `superuser_reserved_connections` (default 3) back.
const SUPERUSER_RESERVED_CONNECTIONS = 3;
export const DIRECT_SESSION_RESERVE = 217;

/**
 * Throws unless the lanes' cluster caps plus the direct-session reserve fit the
 * cluster's `max_connections`, and every lane's pool fits its own cap. Run when
 * the config is rendered, so no PgBouncer is ever configured past the budget.
 */
export function assertLaneBudget(maxConnections: number): void {
  const laneCaps = LANES.reduce(
    (sum, lane) => sum + PGBOUNCER_LANES[lane].clusterCap,
    0,
  );
  if (
    laneCaps + DIRECT_SESSION_RESERVE >
    maxConnections - SUPERUSER_RESERVED_CONNECTIONS
  ) {
    throw new Error(
      `PgBouncer lane budget exceeds the cluster: lane caps (${laneCaps}) + direct-session reserve ` +
        `(${DIRECT_SESSION_RESERVE}) > max_connections (${maxConnections}) - superuser reserve ` +
        `(${SUPERUSER_RESERVED_CONNECTIONS}).`,
    );
  }
  for (const lane of LANES) {
    const spec = PGBOUNCER_LANES[lane];
    if (spec.poolSize > spec.clusterCap) {
      throw new Error(
        `PgBouncer lane ${lane}: pool_size (${spec.poolSize}) exceeds its cluster cap (${spec.clusterCap}).`,
      );
    }
  }
}

// ─── The fork-chain anchor ────────────────────────────────────
//
// macOS keeps a copy of every page the postmaster writes after a fork, in a
// chain of copy objects that each long-lived child (the checkpointer, the io
// workers, the walwriter, …, all forked at startup and never exiting) reads
// through. The kernel collapses that chain only when a child that is IN it
// exits: the levels newer than that child's fork are merged and their old page
// copies freed. A child that exits before the next fork — an autovacuum worker,
// a test's short connection — never triggers it. So a cluster whose children
// are all short-lived grows the chain by one level per fork, forever: the
// scratch cluster (107 databases → ~107 autovacuum worker forks a minute) was
// at depth 64k after 25 h, its startup children holding ~9.7 GiB of page
// copies no process's footprint shows, growing ~650 MB/h; main's stayed at
// depth ~85–540 only because its app's PgBouncer server connections live for
// minutes and then close (measured 2026-12-08 while investigating
// report-1796172379-d4ts04; this plugin's CLAUDE.md, "The fork-chain anchor").
//
// No flaw of ours to design away: the behaviour is the kernel's. The anchor
// makes the collapse a property of the config instead of the traffic: a
// database entry with a forced user and `min_pool_size = 1` makes PgBouncer
// hold one server connection with no client at all, and `server_lifetime`
// closes and replaces it every few minutes — each close collapses every level
// forked during its life. The chain is bounded by the forks of one lifetime
// (~700 levels on scratch, tens of MB). No client connects to the alias.
export const FORK_CHAIN_ANCHOR = {
  /** The `[databases]` alias PgBouncer keeps the connection under. */
  alias: "fork_chain_anchor",
  /** The database it opens: every cluster has it. */
  database: "postgres",
  /** Seconds between two replacements: the chain's bound, in forks of this long. */
  lifetimeSeconds: 300,
} as const;

// ─── The generated config ────────────────────────────────────

/** Where things are, for one PgBouncer: the inputs of its config. */
export interface PgbouncerConfigInputs {
  /** The cluster user; each lane's role is derived from it (`laneUser`). */
  readonly baseUser: string;
  /** The directory holding both Postgres's and PgBouncer's sockets. */
  readonly socketDir: string;
  readonly pgPort: number;
  readonly listenPort: number;
  readonly userlistFile: string;
  readonly pidFile: string;
  /**
   * The file PgBouncer appends its log to (`logfile`), itself — never through
   * a pipe another process must read (`PGBOUNCER_LOG_FILE`). Its bound is the
   * gateway's: past it the file is moved aside and PgBouncer is SIGHUPed,
   * which reopens it (`gateway/service_log.go`).
   */
  readonly logFile: string;
  /** The cluster's `max_connections`, which the lanes are budgeted against. */
  readonly maxConnections: number;
}

export interface PgbouncerConfigFiles {
  /** `pgbouncer.ini`. */
  readonly ini: string;
  /** `userlist.txt` — with `auth_type = trust`, the users that may log in at all. */
  readonly userlist: string;
}

/**
 * The whole PgBouncer config, rendered from the lane table. Pure and
 * deterministic: the start script and every backend render the same bytes, so
 * converging an already-current daemon is a no-op. There is no
 * `default_pool_size`: only lane users can log in (the userlist), and each has
 * its own. And no `min_pool_size`: it would pin idle server connections in
 * every (database, lane) pool used in the last hour — worktrees, forks,
 * throwaway test databases — against the lanes' cluster caps. The one pinned
 * connection is the fork-chain anchor's (`FORK_CHAIN_ANCHOR`), counted against
 * the interactive lane's cap.
 *
 * `tcp_socket_buffer` is applied to Unix sockets too by our PgBouncer build
 * (github.com/equinai/pgbouncer-embedded's `patches/`): every socket here is
 * one (`listen_addr =` is empty, Postgres is dialled on its socket). An
 * unpatched binary reads the same key and applies it to no socket, so the
 * config stays valid whichever binary the machine has pinned.
 *
 * And no `logfile`: PgBouncer runs in the foreground with its stderr on the
 * gateway's log relay (the start script), so its log is the gateway's bounded
 * service channel, never a file it appends to forever.
 */
export function renderPgbouncerConfig(
  inputs: PgbouncerConfigInputs,
): PgbouncerConfigFiles {
  assertLaneBudget(inputs.maxConnections);
  const users = LANES.map((lane) => {
    const spec = PGBOUNCER_LANES[lane];
    return `${laneUser(inputs.baseUser, lane)} = pool_size=${spec.poolSize} max_user_connections=${spec.clusterCap}`;
  }).join("\n");
  const server = `host=${inputs.socketDir} port=${inputs.pgPort}`;
  const anchor = FORK_CHAIN_ANCHOR;
  const ini = `[databases]
* = ${server}
${anchor.alias} = ${server} dbname=${anchor.database} user=${inputs.baseUser} pool_size=1 min_pool_size=1 server_lifetime=${anchor.lifetimeSeconds}

[users]
${users}

[pgbouncer]
listen_addr =
unix_socket_dir = ${inputs.socketDir}
listen_port = ${inputs.listenPort}
pool_mode = transaction
max_client_conn = 200
auth_type = trust
auth_file = ${inputs.userlistFile}
pidfile = ${inputs.pidFile}
logfile = ${inputs.logFile}
tcp_socket_buffer = ${LOCAL_SOCKET_BUFFER_BYTES}
`;
  const userlist = LANES.map(
    (lane) => `"${laneUser(inputs.baseUser, lane)}" ""\n`,
  ).join("");
  return { ini, userlist };
}

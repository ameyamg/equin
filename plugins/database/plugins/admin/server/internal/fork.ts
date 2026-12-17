import { createReadStream } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createDatabaseSql,
  namespaceDatabase,
  type DatabaseRef,
} from "@plugins/database/core";
import { queryRows } from "@plugins/database/plugins/sql-rows/core";
import type { HeldBackend } from "@plugins/infra/plugins/worktree/plugins/backend-hold/core";
import { z } from "zod";
import type { DatabaseCluster } from "@plugins/database/plugins/embedded/core";
import { pgClientBin } from "@plugins/database/plugins/client-tools/server";
import { FORKED_AT_SETTING } from "@plugins/database/plugins/fork-point/core";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import { getAdminPool, libpqSubprocessEnv } from "./pool";
import { runDatabaseDdl } from "./database-ddl";
import { databaseExists, dropDatabase } from "./databases";
import { FreezeCopies } from "./freeze-copies";

// A fork's temp is never served: no namespace names it, so no backend boots on
// it before the rename publishes it under the target's name.
const UNSERVED_TEMP = (cluster: DatabaseCluster, temp: string) => ({
  cluster,
  unserved: temp,
  reason: "a fork's temp, never published: no backend boots on it",
});
import { withDbForkSlot } from "./fork-gate";
import { withForkTempLease } from "./fork-lease";
import { forkTempName } from "./temp-name";
import {
  describeLeftOutForLink,
  describeUndeclaredCopy,
  describeUndeclaredSchema,
  resolveForkPlan,
} from "./fork-plan";
import type { ForkPlan } from "./fork-plan";
import type { ForkExclusions } from "./fork-exclusion";
import { settleCopiedRows } from "./fork-settle";

/**
 * Did this call do the fork, or find it already done?
 *
 * A discriminated result rather than `void` for two reasons: the idempotent
 * no-op is a real outcome a caller may want to say something about, and the
 * plan's findings (schemas nobody claimed, declarations matching nothing) have
 * to reach a surface a human looks at. `forkDatabase` logs them either way; the
 * CLI prints them to the terminal it is running in, and `database/fork`'s job
 * raises the bell.
 */
export type ForkOutcome =
  | { readonly kind: "already-present" }
  | { readonly kind: "forked"; readonly plan: ForkPlan };

// Deliberately NOT the namespace grammar `databases.ts` uses, and deliberately
// not shared with it. A fork's source and target are always MAIN-composition
// namespaces (the main namespace and a checkout's own name), which are single labels
// — a composition's database is created empty by `ensureDatabase`, never forked
// — so the dotted two-label form has no way to arrive here. The temp in between
// never reaches this guard either: `forkTempName` hashes the target to
// `f_<sha8>_<rand8>__forking`, and it is `databases.ts` that validates it.
function assertSafeName(name: string): void {
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
    throw new Error(`Unsafe database name: ${name}`);
  }
}

// Forks `source` into `target` atomically and idempotently.
//
// Atomic publish: the fork populates a per-invocation temp DB (unique name from
// forkTempName) and the LAST step renames it to the canonical `<target>`. The
// canonical name therefore only ever exists once the fork fully completed — an
// interrupted fork leaves at most a disposable temp, never a half-baked
// canonical DB.
//
// Lock-free concurrency: each invocation forks its OWN unique temp, so two
// concurrent callers never clobber each other; the final RENAME arbitrates
// (first writer wins, losers drop their temp). The one advisory lock is the
// temp's LEASE (./fork-lease), which no other fork contends: it only tells the
// orphan sweep the temp is live.
//
// Idempotent: a completed fork (canonical exists) is a no-op. This is the
// precondition that makes durable retry (the `database.fork` job) safe.
//
// `exclusions` is REQUIRED rather than read from the contribution registry here.
// `getContributions()` answers `[]` in any process that never booted the server,
// so a registry read inside this function would make `./equin db fork`
// silently produce a full ~2 GB fork that looks like it worked. A required
// parameter forces every caller to name where its exclusion set came from; see
// `forkExclusions()` in ./fork-exclusion, which fails loudly on the empty case.
// `signal` is optional and ambient (no current caller passes one: the
// `database.fork` job runs detached with no deadline). It cancels the host
// `db-fork` acquire, and once the slot is held it kills whichever of
// dump/restore is running, the temp DB is dropped, and the call throws
// `signal.reason`. That ordering is the point — the temp is reclaimed BEFORE the
// abort is reported, so cancelling a fork never trades a released gate slot for
// a leaked `f_*__forking` database.
//
// Source and target may live in different clusters (decision D46: main's
// database is durable, a worktree's copy is scratch): the dump reads the
// source's cluster, and everything the fork writes — the temp, its lease, the
// restore, the stamp and the rename — happens in the target's.
export async function forkDatabase(
  sourceRef: DatabaseRef,
  targetRef: DatabaseRef,
  exclusions: ForkExclusions,
  signal?: AbortSignal,
): Promise<ForkOutcome> {
  signal?.throwIfAborted();
  const source = sourceRef.name;
  const target = targetRef.name;
  const cluster = targetRef.cluster;
  assertSafeName(source);
  assertSafeName(target);
  // Canonical name only exists on full completion → already done, no-op.
  if (await databaseExists(cluster, target)) return { kind: "already-present" };
  // Turn the DECLARED set into flags by matching it against the SOURCE
  // database's own catalog (./fork-plan), which is also where the declarations
  // get checked against what is actually there — a pattern claimed by two
  // contributions, a `keep` naming no table, a schema nobody claimed at all.
  //
  // Before `CREATE DATABASE temp`, deliberately: the two states ./fork-plan
  // refuses outright must leave no temp behind to sweep.
  const plan = await resolveForkPlan(sourceRef, exclusions);
  // All of these are findings, not failures — see ForkPlan for why neither may
  // stop a fork. They are logged here so EVERY path says them once, and handed
  // back so the caller that has a human (the CLI) or a bell (the fork job) can
  // put them where that human will actually see them.
  for (const line of plan.unmatched) {
    console.warn(`[db-fork] declared exclusion matches nothing: ${line}`);
  }
  for (const s of plan.undeclaredSchemas) {
    console.warn(`[db-fork] ${describeUndeclaredSchema(s)}`);
  }
  for (const link of plan.leftOutForLinks) {
    console.warn(`[db-fork] ${describeLeftOutForLink(link)}`);
  }
  for (const copy of plan.undeclaredCopies) {
    console.warn(`[db-fork] ${describeUndeclaredCopy(copy)}`);
  }
  const published = await copyDatabase(
    sourceRef,
    targetRef,
    {
      excludeTableData: plan.excludeTableData,
      // Every row is in by now: settle the copied rows' in-flight state
      // (`SettleOnFork`), then stamp, so each copied row is older than the
      // fork point and each row the fork's own backend writes is newer.
      settle: async (temp) => {
        await settleCopiedRows(cluster, temp, exclusions.settled);
        await stampForkPoint(cluster, temp);
      },
    },
    signal,
  );
  return published ? { kind: "forked", plan } : { kind: "already-present" };
}

/**
 * The copy behind `forkDatabase` and `moveDatabase`: `source` dumped into a
 * temp in the target's cluster, `settle` run on the temp once every row is
 * in, then the temp published under the target's name. `true` when this
 * call published it, `false` when a concurrent copy did first.
 */
async function copyDatabase(
  sourceRef: DatabaseRef,
  targetRef: DatabaseRef,
  how: {
    readonly excludeTableData: readonly string[];
    readonly settle: (temp: string) => Promise<void>;
  },
  signal?: AbortSignal,
): Promise<boolean> {
  const source = sourceRef.name;
  const target = targetRef.name;
  const cluster = targetRef.cluster;
  const temp = forkTempName(target);
  // Everything from CREATE to RENAME runs under the temp's lease
  // (./fork-lease): it is what tells `database.fork-temp-sweep` this temp is
  // live, at every step — not only while pg_restore happens to be connected.
  return withForkTempLease(cluster, temp, async (): Promise<boolean> => {
    // No stale-temp reap: forkTempName is per-invocation unique, so there is never
    // a stale temp of *our own* name to drop. Orphan reclamation is solely the
    // fork-temp-sweep's job now. Accepted trade-off: a failing target's
    // retries (runAttempts: 5) each mint a fresh temp, so up to ~5 orphan
    // `f_*__forking` DBs can accumulate between the 15-min sweeps — disk cost, not
    // correctness; the sweep reclaims each once its lease is gone.
    // Whole-database DDL (copies the template): the database-DDL bound, not the
    // 60 s default — see ./database-ddl.
    await runDatabaseDdl(
      cluster,
      `fork ${source} → ${target}: CREATE DATABASE ${temp} copies the template database`,
      createDatabaseSql(temp),
    );
    const sourceEnv = await libpqSubprocessEnv(sourceRef.cluster);
    const targetEnv = await libpqSubprocessEnv(cluster);
    const subprocessEnv = (libpq: Record<string, string>) => ({
      ...process.env,
      ...libpq,
      // The dump/restore CLIENTS are darwinbg-demoted below, but the server-side
      // restore runs in a Postgres backend we cannot demote. Disabling parallel
      // maintenance workers keeps each restore's index builds to one backend, so
      // a fork costs at most one un-demotable core (bounded further by the
      // db-fork gate).
      PGOPTIONS: "-c max_parallel_maintenance_workers=0",
    });
    // What NOT to copy comes from the caller, assembled from the `ExcludeFromFork`
    // / `ExcludeSchemaDataFromFork` contributions each owning plugin declares (see
    // ./fork-exclusion) and resolved against the source catalog above. This file
    // names no consumer table. Every flag is `--exclude-table-data`: a table's DDL
    // is always kept and its rows are always dropped, so nothing outside a schema
    // can dangle and no service is handed a database missing a schema it expects.
    // A table they do not name is copied; one copied over the size budget
    // without a `KeepInFork` saying why is reported (`plan.undeclaredCopies`),
    // because the copy only stays small while somebody decides about every
    // table that grows.
    //
    // Gate ONLY the heavy dump|restore pipeline host-wide (the step whose
    // server-side restore work spawn-priority cannot demote); the cheap admin-pool
    // ops (exists/drop/CREATE/RENAME) stay outside the slot. The
    // clients are additionally darwinbg-demoted (`background: true`) so their own
    // CPU/IO (compression, COPY streaming) yields to the interactive backends.
    //
    // Dump to a FILE, then restore from it — never `pg_dump | pg_restore` through
    // `Bun.spawn` (one child's `stdout` stream handed to the other's `stdin`). Bun
    // relays that pipe through JS, and when `pg_dump` exits it intermittently
    // drops the stream's tail: `pg_dump` exits 0, `pg_restore` fails with "could
    // not read from input file: end of file" mid-`COPY`. Reproduced 6/15 with the
    // real exclusion flags on bun 1.4.2, against 0/15 for the same pair joined by
    // a shell pipe. Two sequential `spawnCaptured` calls hold no JS stream at all.
    await withDbForkSlot(async () => {
      const dir = await mkdtemp(join(tmpdir(), "db-fork-"));
      try {
        const archive = join(dir, "source.dump");
        // A caller's signal bounds the fork when it passes one. None does today:
        // the fork job runs detached with no deadline, and the CLI runs in a
        // terminal, where Ctrl-C is the bound.
        const bound = signal
          ? { signal }
          : {
              unbounded:
                "detached fork job / CLI terminal: nothing shorter than the dump bounds it",
            };
        // The dump reads the source's cluster; every restore step writes the
        // target's.
        const dumpOpts = {
          env: subprocessEnv(sourceEnv),
          background: true,
          ...bound,
        };
        const opts = {
          env: subprocessEnv(targetEnv),
          background: true,
          ...bound,
        };
        let failure: string | undefined;
        // An abort makes spawnCaptured kill the child and throw `signal.reason`.
        // Reclaim first, report second: the temp is dropped BEFORE that throw
        // leaves this function, so cancelling a fork never leaks an `f_*__forking`.
        try {
          const dump = await spawnCaptured(
            [
              await pgClientBin("pg_dump"),
              "-Fc",
              "-f",
              archive,
              ...how.excludeTableData.map((t) => `--exclude-table-data=${t}`),
              source,
            ],
            dumpOpts,
          );
          if (dump.exitCode !== 0) {
            failure = `pg_dump exited ${dump.exitCode ?? dump.signalCode}: ${dump.stderr}`;
          } else {
            failure = await restoreFrozen(archive, temp, dir, opts);
          }
        } catch (err) {
          await dropDatabase(UNSERVED_TEMP(cluster, temp));
          throw err;
        }
        if (failure !== undefined) {
          await dropDatabase(UNSERVED_TEMP(cluster, temp));
          throw new Error(
            `forkDatabase(${source} → ${target}) failed: ${failure}`,
          );
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }, signal);

    // The Graphile Worker schema used to be copied by the dump and then dropped
    // from the temp here, and later excluded outright at dump time. Neither
    // survives: `infra/jobs` now declares it with `keep: ["migrations"]`, so the
    // fork inherits the schema's shape and graphile's migration watermark while
    // its rows (pending jobs, crontab watermarks) stay behind. The forked
    // database is born queue-capable instead of being repaired at first boot.

    // Settle the temp (a fork stamps its fork point; a move carries the
    // source's settings). Before the rename, so the canonical name never
    // exists unsettled; a failure here reclaims the temp like any other.
    try {
      await how.settle(temp);
    } catch (err) {
      await dropDatabase(UNSERVED_TEMP(cluster, temp));
      throw err;
    }

    // Atomic publish: rename the fully-populated temp to the canonical name as
    // the last step. ALTER DATABASE … RENAME requires no active connections to
    // the temp — the pg_restore connection is gone, and admin connections go
    // direct to Postgres (not through pgbouncer), so nothing blocks the rename.
    //
    // First-writer-wins arbiter: a concurrent caller may have already renamed its
    // own temp to `<target>`, so this RENAME can raise 42P04 (duplicate_database).
    // If the target now exists (dup, or the postcondition recheck — which also
    // covers a tight two-renamer catalog race surfacing as 23505), we are a loser:
    // drop our temp and return; the target is already published. Anything else is
    // a genuine failure (e.g. temp still has live connections) → rethrow loudly.
    try {
      // Waits on the database-object lock (behind another database's create,
      // drop or rename): the database-DDL bound — see ./database-ddl.
      await runDatabaseDdl(
        cluster,
        `fork ${source} → ${target}: ALTER DATABASE ${temp} RENAME waits on the database lock`,
        `ALTER DATABASE "${temp}" RENAME TO "${target}"`,
      );
    } catch (err) {
      const dup =
        err instanceof Error &&
        "code" in err &&
        (err as { code?: string }).code === "42P04"; // duplicate_database
      if (dup || (await databaseExists(cluster, target))) {
        await dropDatabase(UNSERVED_TEMP(cluster, temp)); // drop our loser temp; target already published
        return false;
      }
      throw err;
    }

    return true;
  });
}

/**
 * Move a held namespace's database into its own cluster (`namespaceCluster`,
 * decision D46) from `from`, where it was made before the host's databases
 * were split: every row and every database-level setting (its fork point
 * included, so the rows it wrote stay its own) copied, published under its
 * name, then the old copy dropped. Its backend must be held down: a write
 * landing after the dump would be lost.
 *
 * Refused when the database is already in both clusters: which copy holds
 * the namespace's data is not this function's to guess.
 */
export async function moveDatabase(
  held: HeldBackend,
  from: DatabaseCluster,
): Promise<void> {
  const target = await namespaceDatabase(held.namespace);
  const source: DatabaseRef = { cluster: from, name: target.name };
  assertSafeName(target.name);
  if (from === target.cluster)
    throw new Error(
      `moveDatabase(${target.name}): it already belongs in the ${from} cluster`,
    );
  if (await databaseExists(target.cluster, target.name))
    throw new Error(
      `moveDatabase(${target.name}): it exists in both the ${from} and the ${target.cluster} cluster; ` +
        `keep one by hand (\`./equin db fork --replace\` re-forks it from main).`,
    );
  const settings = await readDatabaseSettings(source);
  const published = await copyDatabase(source, target, {
    excludeTableData: [],
    settle: (temp) => applyDatabaseSettings(target.cluster, temp, settings),
  });
  // Another copy (a fork job queued for a database it did not see in the
  // other cluster) published the target first: that one is not this data,
  // so the source is the only copy of it and stays.
  if (!published)
    throw new Error(
      `moveDatabase(${target.name}): a concurrent copy created it in the ${target.cluster} cluster ` +
        `while it was being moved from the ${from} one; both are kept — keep one by hand ` +
        `(\`./equin db fork --replace\` re-forks it from main).`,
    );
  await dropDatabase({
    cluster: from,
    unserved: target.name,
    reason: `moved to the ${target.cluster} cluster; its backend is held down`,
  });
}

const DatabaseSettingRow = z.object({
  role: z.string().nullable(),
  setting: z.string(),
});
type DatabaseSetting = z.infer<typeof DatabaseSettingRow>;

/** A database's own settings (`ALTER DATABASE … SET`, `ALTER ROLE … IN DATABASE … SET`): a dump without --create does not carry them. */
async function readDatabaseSettings(
  db: DatabaseRef,
): Promise<DatabaseSetting[]> {
  return queryRows(await getAdminPool(db.cluster), {
    sql: `SELECT r.rolname::text AS role, unnest(s.setconfig) AS setting
            FROM pg_db_role_setting s
            JOIN pg_database d ON d.oid = s.setdatabase
            LEFT JOIN pg_roles r ON r.oid = s.setrole
           WHERE d.datname = $1`,
    params: [db.name],
    row: DatabaseSettingRow,
  });
}

async function applyDatabaseSettings(
  cluster: DatabaseCluster,
  database: string,
  settings: readonly DatabaseSetting[],
): Promise<void> {
  for (const { role, setting } of settings) {
    const eq = setting.indexOf("=");
    const name = setting.slice(0, eq);
    const value = setting.slice(eq + 1);
    // A list setting is stored as its printed list, which one quoted literal
    // would turn into a single element: refused, loudly.
    if (
      eq < 1 ||
      !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ||
      value.includes(",")
    )
      throw new Error(
        `moveDatabase: database setting "${setting}" of ${database} cannot be copied as one value; copy it by hand`,
      );
    const [stmt] = await queryRows(await getAdminPool(cluster), {
      sql:
        role === null
          ? "SELECT format('ALTER DATABASE %I SET %s = %L', $1::text, $2::text, $3::text) AS stmt"
          : "SELECT format('ALTER ROLE %I IN DATABASE %I SET %s = %L', $4::text, $1::text, $2::text, $3::text) AS stmt",
      params:
        role === null ? [database, name, value] : [database, name, value, role],
      row: z.object({ stmt: z.string() }),
    });
    await runDatabaseDdl(
      cluster,
      `move ${database}: carry its setting ${name}`,
      stmt!.stmt,
    );
  }
}

type RestoreOpts = Parameters<typeof spawnCaptured>[1];

/**
 * Restore `archive` into the empty database `temp` with every table's rows
 * loaded frozen. Returns a failure line, or undefined on success.
 *
 * Why not one `pg_restore -d`: its rows land unfrozen, without their commit
 * hint bits, so the fork's first autovacuum (or first reader) sets them — and
 * with data checksums on, the first hint on a page after a checkpoint is
 * WAL-logged as a full-page image. That second pass wrote roughly the fork's
 * whole heap to main's cluster's WAL again, minutes after the restore
 * (measured: see research/2026-12-05-global-fork-wal-frozen-load.md). COPY
 * FREEZE writes rows frozen and pages all-visible in the load's own WAL, so the
 * first vacuum finds nothing to do. Postgres takes it only into a table
 * created in the same transaction, hence three steps:
 *
 * 1. `pg_restore --section=pre-data --section=data -f` writes the tables'
 *    DDL and rows as a plain script (no indexes or constraints: those are
 *    post-data, built after the rows as `pg_restore -d` does),
 * 2. ./freeze-copies rewrites each `COPY … FROM stdin;` to load FREEZE, and
 *    `psql --single-transaction` runs the script, creating and filling every
 *    table in one transaction,
 * 3. `pg_restore --section=post-data -d` builds indexes, constraints and
 *    triggers.
 *
 * Steps 1–2 go through files, never a pipe between two children (see the
 * dump step for why).
 */
async function restoreFrozen(
  archive: string,
  temp: string,
  dir: string,
  opts: RestoreOpts,
): Promise<string | undefined> {
  const script = join(dir, "load.sql");
  const frozenScript = join(dir, "load-frozen.sql");
  const toScript = await spawnCaptured(
    [
      await pgClientBin("pg_restore"),
      "--section=pre-data",
      "--section=data",
      "-f",
      script,
      archive,
    ],
    opts,
  );
  if (toScript.exitCode !== 0) {
    return `pg_restore (pre-data and data, to a script) exited ${toScript.exitCode ?? toScript.signalCode}: ${toScript.stderr}`;
  }
  const rewriter = new FreezeCopies();
  const out = await open(frozenScript, "w");
  try {
    for await (const chunk of createReadStream(script)) {
      await out.writev(rewriter.push(chunk as Buffer));
    }
    await out.writev(rewriter.end());
  } finally {
    await out.close();
  }
  await rm(script);
  const load = await spawnCaptured(
    [
      await pgClientBin("psql"),
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "--single-transaction",
      "-d",
      temp,
      "-f",
      frozenScript,
    ],
    opts,
  );
  if (load.exitCode !== 0) {
    return `psql (frozen load of ${rewriter.copies} tables) exited ${load.exitCode ?? load.signalCode}: ${load.stderr}`;
  }
  await rm(frozenScript);
  const postData = await spawnCaptured(
    [
      await pgClientBin("pg_restore"),
      "--section=post-data",
      "-d",
      temp,
      archive,
    ],
    opts,
  );
  if (postData.exitCode !== 0) {
    return `pg_restore (post-data) exited ${postData.exitCode ?? postData.signalCode}: ${postData.stderr}`;
  }
  return undefined;
}

/**
 * Stamp `database` with its fork point (`database/fork-point`): now, on the
 * cluster's clock — the one every `created_at` default reads — so a worktree
 * backend can tell the rows it inherited (the conversations main's backend
 * follows) from the ones it wrote. Seen by every session opened afterwards.
 */
async function stampForkPoint(
  cluster: DatabaseCluster,
  database: string,
): Promise<void> {
  assertSafeName(database);
  // `ALTER DATABASE … SET` takes a literal only, so the clock is read and
  // spliced in server-side.
  await runDatabaseDdl(
    cluster,
    `stamp ${database}'s fork point: ALTER DATABASE SET ${FORKED_AT_SETTING}`,
    `DO $$ BEGIN EXECUTE format('ALTER DATABASE %I SET ${FORKED_AT_SETTING} = %L', '${database}', clock_timestamp()::text); END $$`,
  );
}

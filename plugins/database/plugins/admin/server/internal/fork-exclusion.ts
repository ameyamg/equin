import type { PgTable } from "drizzle-orm/pg-core";
import {
  defineServerContribution,
  type ServerContribution,
} from "@plugins/framework/plugins/server-core/core";
import { tableLabel } from "./table-label";
import { SettleOnFork, type ForkSettle } from "./fork-settle";

// A plugin opts ITS OWN table's ROWS out of the worktree DB fork by adding
// `ExcludeFromFork({ table, reason })` to its server `contributions`. The table
// is created in the forked DB with its full DDL but no rows.
//
// WHEN TO USE THIS — and the trade you are making. A worktree DB is forked from
// main so an agent starts with the tasks, conversations and pages it needs to do
// its job. Excluding a table says "a fresh worktree has no use for main's rows
// here, and will never re-populate them." That is the correct trade for two
// kinds of table:
//
//   - **Host-local observability.** Traces, slow-op aggregates, crash reports,
//     model-call logs, notifications. These record what happened on the machine
//     that produced them; an inherited row is at best noise in the fork's own
//     debug pane and at worst a phantom (main's undismissed notifications
//     appearing in a fresh worktree's bell). They are also, by volume, most of
//     the fork — `traces` alone is 949 MB of a 2057 MB source database.
//     (Leaving rows out of the nightly BACKUP is a separate decision with its
//     own token — `ExcludeFromBackup` in ./backup-exclusion. `traces` declares
//     both.)
//   - **Derived state rebuilt on boot.** The live-state snapshot + changelog are
//     a cold-boot accelerator; `boot-init.ts` degrades to a full recompute when
//     they are absent.
//
// It is the WRONG trade for anything a human authored or an agent must read.
// `reason` is required so the decision is a reviewed, documented one rather than
// a silent data-loss footgun — the exclusion is invisible until someone wonders
// why a table in their fork is empty.
//
// EXCLUDE DERIVED STATE TOGETHER WITH ITS SOURCES. A persisted live-state value
// is computed FROM other tables; keeping the snapshot while emptying a table it
// read makes the fork serve a value that disagrees with the rows behind it. That
// is why `live_state_snapshot` and `live_state_changelog` are excluded alongside
// the observability tables rather than kept as an optimisation.
//
// This token lives in `database/admin` rather than beside the fork JOB in
// `database/fork` because `database/fork` imports `shell/notifications` (to
// report a failed fork) and `shell/notifications` is itself a declaring plugin —
// hosting the token there would close a cycle. `admin` reaches only two leaf
// plugins, so no declaring plugin can ever cycle back into it.
//
// A DATA list (`data: true`): the build writes every entry down
// (server-core's `list-entries.generated.ts`) and every host reads the list
// from there — so the fork job reads all of it without starting a single
// contributor, and an entry cannot be missing in its process while present in
// the server's. A contributor passes a table object (refactor-safe, a typo is
// a tsc error); the entry is its name.
export const ExcludeFromFork = defineServerContribution("fork-data-exclusion", {
  project: (c: { table: PgTable | string; reason: string }) => ({
    table: tableLabel(c.table),
    reason: c.reason,
  }),
  docLabel: (c: { table: string }) => c.table,
  data: true,
});

// The other answer to the same question: a table whose rows EVERY fork copies,
// on purpose. Copying is still what an undeclared table gets — a table born
// small costs a fork nothing, and leaving out rows an agent needs is the worse
// failure — but a table is not born the size it grows to. The fork plan names
// every table it copies that is bigger than FORK_TABLE_BUDGET_BYTES in the
// source and declared by neither token (`ForkPlan.undeclaredCopies`), and the
// fork job files a report per table. So a big table is copied into every
// worktree only once somebody has said why — here, in `reason` — rather than
// because nobody looked: the fork's copy reached 482 MB (2026-12-05) against
// the ~34 MB its exclusions were written for, through tables that each grew
// with nobody deciding.
//
// Declaring both tokens on one table is refused at build time
// (`admin:exclusions-closed`).
//
// The budget is a guard, and says so. Compensates for: copy-by-default — a
// table nobody declared is copied, so the decision is only forced once the
// table has grown. A build-time rule making every table declare a policy at
// birth would force it earlier; it cannot replace this one, because a table
// declared (or born) small grows afterwards in main's data, which no build
// sees — `entity_versions` and `test_file_results` grew that way.
export const KeepInFork = defineServerContribution("fork-data-keep", {
  project: (c: { table: PgTable | string; reason: string }) => ({
    table: tableLabel(c.table),
    reason: c.reason,
  }),
  docLabel: (c: { table: string }) => c.table,
  data: true,
});

/**
 * Above this size in the source (`pg_total_relation_size`), a table the fork
 * copies must be declared `KeepInFork`, or the fork reports it. Every byte
 * copied is written again as WAL on the shared cluster for every new worktree:
 * a 510 MB copy wrote 466 MB of WAL in its restore (2026-12-05), and
 * autovacuum's first pass over the fresh heap pages writes more after it. So
 * a 10 MB table costs ~10 MB of WAL or more per attempt, about 1 GB a day at
 * main's ~100 attempts a day.
 */
export const FORK_TABLE_BUDGET_BYTES = 10 * 1024 * 1024;

// Schemas a plugin's runtime creates for ITSELF rather than declaring as drizzle
// tables — a job queue's bookkeeping, a sync engine's replication state.
// Inheriting their CONTENTS is not merely wasteful, it is wrong: the rows
// describe the producing database.
//
// THE DECLARATION STATES WHAT SURVIVES, NOT WHAT GOES. The schema's DDL is
// always kept and its rows are always dropped; `keep` names the few tables whose
// rows come across anyway. There is deliberately no way to spell "remove the
// schema itself":
//
//   - Nothing can be left dangling. Publications and event triggers are
//     database-level objects that `pg_dump` emits regardless, and each one
//     naming a now-missing schema is a `pg_restore` error. A runtime that
//     installs a publication and event triggers outside its schemas, pointing
//     back in, is exactly that case — removing such schemas once broke the
//     restore on seven statements.
//   - Nothing is born incomplete. A schema that is deleted needs an owner to put
//     it back, and "who recreates it" has no spelling in a contribution — it was
//     prose in a `reason` string. `graphile_worker` is what that cost: a
//     freshly-forked database could not accept a transactional job enqueue until
//     a backend had booted against it.
//
// `keep` is what makes dropping the schema unnecessary. Graphile records its
// migration watermark in `graphile_worker.migrations`, INSIDE the schema; empty
// every table and graphile boots believing it is unmigrated and re-issues
// `CREATE TABLE` against tables that already exist. Keeping that one table — and
// only that one — gives a fork a schema graphile already considers installed,
// with no inherited jobs and no inherited crontab watermarks.
//
// `keep: []` is required rather than optional: "nothing in this schema comes
// across" is the decision being asked for, and an omitted field is not a
// decision.
//
// `schema` is a glob (`ext*` matches a whole `ext`, `ext_0`, `ext_0/log`
// family). It is matched by US against the source catalog, never by
// `pg_dump` — see ./fork-plan, which also refuses a schema no declaration
// matches at all.
export const ExcludeSchemaDataFromFork = defineServerContribution<{
  schema: string;
  keep: readonly string[];
  reason: string;
}>("fork-schema-data-exclusion", { docLabel: (c) => c.schema, data: true });

// `ExcludeFromFork` can take a table OBJECT (see ./table-label) because the
// table is ours, and `ExcludeSchemaDataFromFork` cannot, because a foreign
// runtime's schema has none. That tsc-checked spelling is why the two
// contributions above stay two, now that both only ever empty tables: merging
// them would mean giving up the checked form for the twelve declarations that
// have it. (The checked form is the contributor's input; the entry the build
// writes down is the name.)

/** One schema-level declaration, as pure data. */
export interface ForkSchemaExclusion {
  /** Glob matched against the SOURCE database's schema names. */
  readonly schema: string;
  /** Exact table names whose rows survive the fork. */
  readonly keep: readonly string[];
}

/**
 * What `forkDatabase` must be told not to copy — the DECLARED set, verbatim.
 *
 * Pure data on purpose: turning it into `pg_dump` flags is a separate step
 * that needs the source database — see ./fork-plan.
 */
export interface ForkExclusions {
  /** Table names in the app schema (`public`) whose rows are dropped. */
  readonly tables: readonly string[];
  /** Foreign schemas whose rows are dropped, minus each one's `keep` list. */
  readonly schemas: readonly ForkSchemaExclusion[];
  /**
   * Table names in `public` whose rows every fork copies on purpose
   * (`KeepInFork`): exempt from the size budget, never left out by it.
   */
  readonly kept: readonly string[];
  /**
   * Columns whose copied value the fork overwrites before publishing
   * (`SettleOnFork`, ./fork-settle): state about work in flight in the
   * source, which no process of the fork will ever finish.
   */
  readonly settled: readonly ForkSettle[];
}

// The declared exclusion set, read two ways:
//
//   - `forkExclusions()` — what every host and `./equin db fork` reads: the
//     data lists, i.e. what the build wrote down (installed by every boot, and
//     by the db fork probe, which boots nothing);
//   - `forkExclusionsFrom(plugins)` — the CODE side, from loaded plugin
//     definitions, for a check or test asking what the code declares (the
//     migrations check's declared-schema inputs).
//
// Both THROW on an empty set. Silently returning "exclude nothing" would
// produce a full ~2 GB fork that looks like it worked; the declarations in
// this repo guarantee a non-empty set in any complete graph, so an empty one
// means the wrong (or no) entries were read. (`getContributions()` itself
// already throws in a process that never installed them.)
export function forkExclusions(): ForkExclusions {
  return toForkExclusions(
    ExcludeFromFork.getContributions(),
    ExcludeSchemaDataFromFork.getContributions(),
    KeepInFork.getContributions(),
    SettleOnFork.getContributions(),
    "forkExclusions()",
  );
}

export function forkExclusionsFrom(
  plugins: readonly { contributions?: readonly ServerContribution[] }[],
): ForkExclusions {
  return toForkExclusions(
    ExcludeFromFork.from(plugins),
    ExcludeSchemaDataFromFork.from(plugins),
    KeepInFork.from(plugins),
    SettleOnFork.from(plugins),
    `forkExclusionsFrom(${plugins.length} plugins)`,
  );
}

function toForkExclusions(
  tables: readonly { table: string }[],
  schemas: readonly { schema: string; keep: readonly string[] }[],
  kept: readonly { table: string }[],
  settled: readonly ForkSettle[],
  reader: string,
): ForkExclusions {
  if (tables.length === 0 && schemas.length === 0) {
    throw new Error(
      `${reader}: no fork exclusions are declared by any plugin of this composition.`,
    );
  }
  return {
    tables: tables.map((c) => c.table),
    schemas: schemas.map((c) => ({ schema: c.schema, keep: c.keep })),
    kept: kept.map((c) => c.table),
    settled: settled.map((c) => ({
      table: c.table,
      column: c.column,
      value: c.value,
    })),
  };
}

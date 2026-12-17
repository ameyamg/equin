import { namespaceDatabaseSync } from "@plugins/database/core";
import { gatewayPortSync } from "@plugins/infra/plugins/launcher/plugins/gateway-port/data-dirs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import {
  describeLeftOutForLink,
  describeUndeclaredCopy,
  describeUndeclaredSchema,
  dropNamespaceDatabase,
  findNamespaceDatabase,
  forkDatabase,
} from "@plugins/database/plugins/admin/server";
import type {
  ForkExclusions,
  ForkOutcome,
} from "@plugins/database/plugins/admin/server";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import type { AppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import {
  asNamespace,
  MAIN_WORKTREE_NAME,
} from "@plugins/infra/plugins/namespace/core";
import { holdBackendDown } from "@plugins/infra/plugins/worktree/plugins/backend-hold/server";
import type { HeldBackend } from "@plugins/infra/plugins/worktree/plugins/backend-hold/core";
import { checkoutNamespace } from "@plugins/infra/plugins/paths/core";
import { readFileSync } from "@plugins/packages/plugins/timed-fs/core";
import { LEGACY_IDS } from "@plugins/framework/plugins/product-name/core";

// What a fork must not copy is DECLARED by the plugins that own the tables
// (`ExcludeFromFork` / `ExcludeSchemaDataFromFork`): two data lists, which the
// build writes down from THIS checkout's code (server-core's
// `list-entries.generated.ts`) and every host reads from there. A child
// process (`./declared-exclusions-probe.ts`) reads them for the registry this
// checkout's backend would boot, loading no plugin and touching no database.
// A child, because selecting the registry declares a runtime namespace, which
// a CLI process must not have (see the probe's header).
//
// It used to ask a RUNNING backend over HTTP (this checkout's, else main's),
// which made the recovery path depend on the thing it recovers from:
// `--replace` exists for a worktree DB that cannot boot, and on 2026-11-08 it
// could not run while main's backend was crash-looping and then down.
//
// A missing input is still loud, never an empty set: entries never installed
// throw, `forkExclusions` throws when the registry declares no exclusion at
// all, and an answer that does not parse is refused — forking with none would
// copy ~2 GB of main's traces and notifications and look like it worked.
const PROBE = join(import.meta.dir, "declared-exclusions-probe.ts");

const ForkExclusionsSchema = z.object({
  tables: z.array(z.string()),
  schemas: z.array(z.object({ schema: z.string(), keep: z.array(z.string()) })),
  kept: z.array(z.string()),
  settled: z.array(
    z.object({
      table: z.string(),
      column: z.string(),
      value: z.union([z.boolean(), z.number(), z.string(), z.null()]),
    }),
  ),
});

async function declaredForkExclusions(root: AppPath): Promise<ForkExclusions> {
  const namespace = await checkoutNamespace(root);
  const dir = mkdtempSync(join(tmpdir(), "equin-fork-exclusions-"));
  try {
    const out = join(dir, "exclusions.json");
    const probe = await spawnCaptured(
      [process.execPath, PROBE, "--namespace", namespace, "--out", out],
      {
        cwd: root,
        unbounded:
          "a CLI a human watches: it loads this checkout's plugin graph, as " +
          "long as a backend's load waves take, and has no shorter deadline to borrow",
      },
    );
    if (probe.exitCode !== 0) {
      throw new Error(
        `Could not read the fork exclusions this checkout declares: loading ` +
          `its plugin graph (as "${namespace}") exited ${probe.exitCode}:\n` +
          `${probe.stderr.slice(-4000)}\nNothing was dropped or forked.`,
      );
    }
    return ForkExclusionsSchema.parse(JSON.parse(readFileSync(out, "utf8")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What `forkFromMain` did. */
export interface ForkFromMain {
  outcome: ForkOutcome;
  /**
   * The namespace's backend, stopped and HELD down because its database was
   * dropped (`replace` over an existing database); `null` when nothing was
   * dropped. Still held on return: the caller ends the hold with a deploy
   * start — `startBackend(held)`, or `./equin build`'s own restart.
   */
  held: HeldBackend | null;
}

/**
 * Fork main's (base) database into `name` — the one operation behind
 * `./equin db fork [--replace]` and the build's orphaned-migration re-fork.
 *
 * `replace`: drop `name` first, every row only it has lost. Backend down
 * before its data: the namespace's backend (if it runs) is stopped and held
 * down before its database is dropped, and stays held when this returns — a
 * fork that fails in between leaves it held (`./equin build`, a deploy
 * start, releases it), never serving against a database that is not there.
 * Refused for main's database.
 *
 * The exclusions are read BEFORE anything is dropped: if this checkout's
 * graph cannot be read, it fails with the existing database still in place.
 * Prints what it does, and the fork's findings, to the terminal.
 */
export async function forkFromMain(opts: {
  root: AppPath;
  name: string;
  replace: boolean;
}): Promise<ForkFromMain> {
  const { root, name, replace } = opts;
  if (replace && name === MAIN_WORKTREE_NAME) {
    throw new Error(
      `--replace drops the target first; "${name}" is main's database and is never replaced.`,
    );
  }
  // Its database in ANY cluster counts (one forked before the split is still
  // in the durable cluster until its build moves it): a fork beside it would
  // strand its rows, and replaced means none is left behind.
  const existing = (await findNamespaceDatabase(asNamespace(name))) !== null;
  if (existing && !replace)
    return { outcome: { kind: "already-present" }, held: null };
  const exclusions = await declaredForkExclusions(root);
  // Main's database is the durable cluster's; the copy lands in its own
  // namespace's cluster (decision D46).
  const target = namespaceDatabaseSync(asNamespace(name));
  const held = existing
    ? await holdBackendDown(asNamespace(name), gatewayPortSync(), {
        reason: "Re-forking this worktree's database from main",
      })
    : null;
  if (held !== null) {
    console.log(`Dropping "${name}": every row only it has is lost...`);
    await dropNamespaceDatabase(held);
  }
  console.log(`Forking "${LEGACY_IDS.pgBaseDatabase}" → "${name}"...`);
  const outcome = await forkDatabase(
    { cluster: "durable", name: LEGACY_IDS.pgBaseDatabase },
    target,
    exclusions,
  );
  // A human is watching this terminal, so it is the right place to say what the
  // fork found: declarations that matched nothing (benign) and schemas nobody
  // claimed (their rows just got copied). Neither stops a fork — see `ForkPlan`
  // — and in the app the same findings reach the bell instead.
  if (outcome.kind === "forked") {
    for (const line of outcome.plan.unmatched) {
      console.warn(`  note: ${line}`);
    }
    for (const s of outcome.plan.undeclaredSchemas) {
      console.warn(`  warning: ${describeUndeclaredSchema(s)}`);
    }
    for (const link of outcome.plan.leftOutForLinks) {
      console.warn(`  note: ${describeLeftOutForLink(link)}`);
    }
    for (const copy of outcome.plan.undeclaredCopies) {
      console.warn(`  warning: ${describeUndeclaredCopy(copy)}`);
    }
  }
  return { outcome, held };
}

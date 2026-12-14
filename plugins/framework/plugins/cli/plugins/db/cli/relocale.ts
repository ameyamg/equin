import { basename } from "node:path";
import type { CliAction } from "@plugins/framework/plugins/cli/core";
import {
  dropLocaleMoveBackup,
  moveDatabaseToDeclaredLocale,
  relocaleBackupName,
  revertLocaleMove,
} from "@plugins/database/plugins/admin/server";
import { gatewayPortSync } from "@plugins/infra/plugins/launcher/plugins/gateway-port/data-dirs";
import {
  asNamespace,
  MAIN_WORKTREE_NAME,
} from "@plugins/infra/plugins/namespace/core";
import { getWorktreeRoot } from "@plugins/infra/plugins/spawn/core";
import {
  holdBackendDown,
  startBackend,
} from "@plugins/infra/plugins/worktree/plugins/backend-hold/server";

// `./equin db relocale`: the move itself is `database/admin`'s
// (`moveDatabaseToDeclaredLocale`, which keeps the original); here the target,
// the backend hold around it, and the deploy start that ends the hold —
// whatever the move did. Main's move is the user's decision (D40): refused
// without --main.
const run: CliAction<
  [string | undefined],
  { revert?: boolean; dropBackup?: boolean; main?: boolean; jobs?: string }
> = async (target, opts) => {
  const name = target ?? basename(await getWorktreeRoot());
  if (name === MAIN_WORKTREE_NAME && opts.main !== true)
    throw new Error(
      `"${name}" is main's database: equin is offline while it moves. Pass --main to mean it.`,
    );
  if (opts.dropBackup === true) {
    const dropped = await dropLocaleMoveBackup(asNamespace(name));
    console.log(
      dropped
        ? `Dropped "${relocaleBackupName(name)}" (the original of "${name}").`
        : `No kept original for "${name}".`,
    );
    return;
  }
  const jobs = Number(opts.jobs ?? "8");
  if (!Number.isInteger(jobs) || jobs < 1)
    throw new Error(`--jobs must be a positive integer, got ${opts.jobs}`);
  const t0 = performance.now();
  const held = await holdBackendDown(asNamespace(name), gatewayPortSync(), {
    reason:
      opts.revert === true
        ? "Putting the database back as it was before its locale move"
        : "Moving the database to its declared locale (C.UTF-8)",
  });
  const tHeld = performance.now();
  console.log(
    `Backend of "${name}" held (${((tHeld - t0) / 1000).toFixed(1)} s).`,
  );
  try {
    if (opts.revert === true) {
      await revertLocaleMove(held);
      console.log(
        `"${name}" is its original again; the moved copy is dropped.`,
      );
    } else {
      const out = await moveDatabaseToDeclaredLocale(held, {
        jobs,
        log: (l) => console.log(l),
      });
      if (out.kind === "already-declared")
        console.log(
          `"${name}" is already on the declared locale — nothing to do.`,
        );
      else
        console.log(
          `"${name}" moved from ${out.from}: ${out.tables} tables, ${out.rows} rows identical ` +
            `(recomputed, not compared: ${out.recomputed.join(", ") || "none"}). ` +
            `Original kept as "${out.backup}", stamped verified (--revert / --drop-backup).`,
        );
    }
  } finally {
    const tStart = performance.now();
    await startBackend(held);
    const tEnd = performance.now();
    console.log(
      `Backend started (${((tEnd - tStart) / 1000).toFixed(1)} s). Offline in total: ${((tEnd - t0) / 1000).toFixed(1)} s.`,
    );
  }
};

export default run;

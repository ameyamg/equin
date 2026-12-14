import { getWorktreeRoot } from "@plugins/infra/plugins/spawn/core";
import {
  checkoutNamespace,
  isMainCheckoutOrSlot,
  worktreeArtifacts,
} from "@plugins/infra/plugins/paths/core";
import type { AppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import type { Namespace } from "@plugins/infra/plugins/namespace/core";
import { join } from "node:path";
import { CLI_NAME } from "@plugins/framework/plugins/cli/plugins/cli-name/core";
import { withDirectOp } from "@plugins/framework/plugins/cli/plugins/op-runtime/cli";
import { declaredDepSmokes } from "./dep-smokes";
import { realGates } from "./gates";
import type { Cooldown, Updater } from "../../core/internal/updater";
import {
  armPutBackGuard,
  holdUpgradeLock,
  openJournal,
  putBackInterrupted,
  UpgradeRunningError,
} from "./put-back";
import {
  runUpgrade,
  type UpgradeReceipt,
  type UpgradeSelection,
} from "./runner";

/** The verdicts that leave the run ended well: what it moved landed, or there was nothing to move. */
const GOOD_VERDICTS = new Set(["upgraded", "partial", "current", "waiting"]);

/**
 * The checkout an upgrade (or its put-back) runs in: never main's own
 * checkout nor one of main's slots (infra/git/main-slots) — both run (or
 * land) main's code, neither is where an upgrade is proven.
 */
async function upgradeCheckout(
  what: string,
): Promise<{ root: AppPath; slug: Namespace }> {
  const root = await getWorktreeRoot();
  if (await isMainCheckoutOrSlot(root)) {
    throw new Error(
      `Refusing to run the ${what} upgrade in the main checkout. Main's backend runs on its locks; ` +
        "a new release is proven in a worktree and reaches main through `./equin push`.",
    );
  }
  return { root, slug: await checkoutNamespace(root) };
}

/**
 * `./equin deps upgrade [<id>]` (and its alias `toolchain upgrade`) in
 * this checkout, as an `upgrade` op: its marker and op-log record, so a call
 * that reaches its time limit hands it off and `./equin await upgrade` reads
 * its verdict (`cli/call-handoff`). It holds no host grant: every gate it runs
 * is an op that takes its own.
 *
 * Refuses the main checkout, takes this checkout's upgrade lock (one run at a
 * time), puts back what a run that died left in place, then runs the real
 * gates with the moves journaled and a put-back guard armed
 * (`./put-back.ts`), so the moves land or are put back however this process
 * ends. Writes the receipt in the worktree data dir (`deps-upgrade-<id>.json`
 * for one updater, `deps-upgrade.json` for a batch of several). Returns the
 * receipt when something landed or nothing could (`current`, `waiting`);
 * throws on `regressed`, `aborted` (files already put back) and
 * `holds-to-review` (nothing touched), so every caller exits non-zero on them.
 *
 * `updaterOf` resolves an updater a dead run journaled (every declared one for
 * `deps upgrade`; the alias knows only mise).
 */
export async function upgradeThisWorktree(
  selection: readonly UpgradeSelection[],
  opts: { cooldown: Cooldown; updaterOf: (id: string) => Updater | undefined },
): Promise<UpgradeReceipt> {
  const what = selection.map((s) => s.updater.id).join(", ");
  const { root, slug } = await upgradeCheckout(what);
  const only = selection.length === 1 ? selection[0] : undefined;
  const receiptPath =
    only !== undefined
      ? worktreeArtifacts.depsUpgrade(slug, only.updater.id)
      : worktreeArtifacts.depsUpgradeBatch(slug);
  const log = (line: string) => console.log(line);

  // Set by the op's body (a closure, so a holder rather than a `let`).
  const ran: { receipt: UpgradeReceipt | null } = { receipt: null };
  // The op's own grant is `null`: an upgrade is never admitted (op-runtime's
  // OP_POOL). `max` is unread for it.
  await withDirectOp("upgrade", { max: 1 }, async () => {
    // Held until this process ends: the kernel frees it however it ends,
    // which is what wakes the guard.
    holdUpgradeLock(worktreeArtifacts.depsUpgradeLock(slug));
    await putBackInterrupted({
      root,
      journalPath: worktreeArtifacts.depsUpgradePutBack(slug),
      updaterOf: opts.updaterOf,
      log,
    });
    // The guard before the journal: a guard that cannot start leaves no
    // journal behind, and one started before any journal just exits.
    await armPutBackGuard({
      root,
      lock: worktreeArtifacts.depsUpgradeLock(slug),
      journal: worktreeArtifacts.depsUpgradePutBack(slug),
      log: worktreeArtifacts.depsUpgradePutBackLog(slug),
      putBack: [join(root, CLI_NAME), "deps", "upgrade", "--put-back"],
    });
    const journal = openJournal(
      worktreeArtifacts.depsUpgradePutBack(slug),
      receiptPath,
    );
    const receipt = await runUpgrade({
      selection,
      root,
      receiptPath,
      gates: realGates(root, slug),
      log,
      cooldown: opts.cooldown,
      journal,
      depSmokes: declaredDepSmokes,
    });
    journal.settle();
    ran.receipt = receipt;
    return GOOD_VERDICTS.has(receipt.verdict) ? "success" : "failed";
  });
  const done = ran.receipt;
  if (done === null)
    throw new Error(`${what}: the upgrade op ended without a receipt.`);
  console.log(`\nverdict: ${done.verdict}`);
  if (done.verdict === "regressed")
    throw new Error(
      `${what}: regressed — nothing landed, the locks were put back (the receipt names each culprit).`,
    );
  if (done.verdict === "holds-to-review")
    throw new Error(
      `${what}: ${done.holdsToReview.length} hold(s) past their review date — nothing was planned. ` +
        "Lift each (delete it) or renew it (a new `reviewBy` and a reason saying what was checked), then run again.",
    );
  if (done.verdict === "aborted")
    throw new Error(
      `${what}: aborted before a verdict — the locks were put back.\n${done.error ?? ""}`,
    );
  return done;
}

/**
 * `./equin deps upgrade --put-back`: put back what a run that died left in
 * this checkout (its journal), and nothing else. What the put-back guard runs
 * the moment a run ends without having done so; by hand, it is the same.
 * Refused while a run holds the lock — it puts back itself.
 */
export async function putBackThisWorktree(
  updaterOf: (id: string) => Updater | undefined,
): Promise<void> {
  const { root, slug } = await upgradeCheckout("put-back of an");
  const log = (line: string) => console.log(line);
  await withDirectOp("upgrade", { max: 1 }, async () => {
    try {
      holdUpgradeLock(worktreeArtifacts.depsUpgradeLock(slug));
    } catch (err) {
      if (!(err instanceof UpgradeRunningError)) throw err;
      // A run started since: it puts a journal back before anything else.
      log(`${err.message}
It puts back any interrupted upgrade first; nothing to do here.`);
      return "success";
    }
    const did = await putBackInterrupted({
      root,
      journalPath: worktreeArtifacts.depsUpgradePutBack(slug),
      updaterOf,
      log,
    });
    if (!did)
      log("No interrupted upgrade in this checkout: nothing to put back.");
    return "success";
  });
}

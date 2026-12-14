import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { flockTry } from "@plugins/packages/plugins/flock/core";
import {
  openOwnedFdSync,
  type OwnedFd,
} from "@plugins/packages/plugins/owned-fd/core";
import { scriptPath } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import type { AppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import type { Updater } from "../../core/internal/updater";
import type { UpgradeJournal } from "./runner";
import {
  closeReceipt,
  type Journal,
  readJournal,
  restoreJournalFiles,
  writeAtomic,
} from "./journal-files";

/**
 * A dependency upgrade's moves are a TRANSACTION on the checkout's files: they
 * land only when the gates prove them, and on any other end they are put back —
 * a kill included, SIGKILL too, which runs no handler in the dying process.
 *
 * On 2026-12-14 a `deps upgrade` was killed at an agent call's 2 h limit in its
 * candidate's last smoke test: its in-process put-back never ran, and its
 * package.json ranges, bun.lock, Cargo.locks and .python-version were restored
 * by hand (12 files), the receipt stuck at `running`.
 *
 * Three pieces, none of which needs the dying process to do anything:
 *
 * - **The lock** (`worktreeArtifacts.depsUpgradeLock`): an exclusive kernel
 *   flock a run holds for its whole life — one run per checkout, and a dead
 *   run's lock frees the instant it dies.
 * - **The journal** (`depsUpgradePutBack`): the files' bytes before the first
 *   move and the updaters whose installs follow them, written durably BEFORE
 *   any move and removed once the moves landed or the files are back. A journal
 *   whose lock is free is a run that died mid-move.
 * - **The guard** (`../../scripts/put-back-guard.ts`): a process re-parented
 *   to launchd (double-forked, a session of its own) the run starts, blocked
 *   on the lock. When the run ends, however it ends, the kernel grants it; a
 *   journal of that run still there means the files were not put back. It puts
 *   the bytes back itself, with plain fs (`./journal-files.ts`) — before
 *   anything boots on the candidate's tree, which may be what broke — then runs
 *   `./equin deps upgrade --put-back` for each updater's `sync`, on the
 *   restored tree. A run that ended properly removed the journal, so the guard
 *   just exits.
 *
 * And the next run puts a journal back before anything else
 * (`putBackInterrupted`) — for what took the guard too (a reboot, a power
 * loss).
 */

/** Another run (or its put-back) holds this checkout's upgrade lock. */
export class UpgradeRunningError extends Error {
  constructor(lockPath: string) {
    super(
      `Another \`./equin deps upgrade\` (or its put-back) is running in this checkout — it holds ${lockPath}. ` +
        "Wait for it: `./equin await upgrade`.",
    );
    this.name = "UpgradeRunningError";
  }
}

/**
 * Take this checkout's upgrade lock (`worktreeArtifacts.depsUpgradeLock`) for the rest of this process's life (the
 * fd is never closed: the kernel drops it when the process ends, by any
 * means). Throws {@link UpgradeRunningError} when another holds it.
 */
export function holdUpgradeLock(path: AppPath): OwnedFd {
  mkdirSync(dirname(path), { recursive: true });
  const fd = openOwnedFdSync(path, "a");
  if (!flockTry(fd.fd)) {
    fd.close();
    throw new UpgradeRunningError(path);
  }
  return fd;
}

/**
 * The run's journal at `path`, opened at the run's start (so a run killed even
 * before its first move has its `running` receipt closed by whoever puts it
 * back). `settle()` after the run returns: removes a journal holding no bytes
 * (the run never moved anything, or `clear()`ed — which empties it rather
 * than removing it, so the receipt written after is closed even if a kill
 * comes in between), keeps one whose put-back failed — for the guard, or the next run, to finish.
 */
export function openJournal(
  path: string,
  receiptPath: string,
): UpgradeJournal & { settle(): void } {
  const base = {
    receiptPath,
    pid: process.pid,
    startedAt: new Date().toISOString(),
  };
  writeAtomic(path, { ...base, files: null, updaters: [] } satisfies Journal);
  let holdsBytes = false;
  return {
    record(saved, updaters) {
      writeAtomic(path, {
        ...base,
        files: Object.fromEntries(saved),
        updaters: [...updaters],
      } satisfies Journal);
      holdsBytes = true;
    },
    // The files are back (or landed): the journal keeps no bytes, but stays
    // until settle() — after the receipt is written — so a kill in between
    // still has its `running` receipt closed by whoever wakes.
    clear() {
      writeAtomic(path, {
        ...base,
        files: null,
        updaters: [],
      } satisfies Journal);
      holdsBytes = false;
    },
    settle() {
      if (!holdsBytes) rmSync(path, { force: true });
    },
  };
}

/**
 * Put back what a run that died left in place, if it did: restore the
 * journal's files, run each updater's `sync` (installs follow the files
 * again), close the dead run's receipt as `aborted`, remove the journal. The
 * caller holds the upgrade lock ({@link holdUpgradeLock}), so the run that
 * wrote the journal is gone. Returns whether there was anything to do.
 *
 * `updaterOf` resolves a journaled updater id; one it cannot resolve throws
 * before anything is touched.
 */
export async function putBackInterrupted(args: {
  root: AppPath;
  journalPath: string;
  updaterOf: (id: string) => Updater | undefined;
  log: (line: string) => void;
}): Promise<boolean> {
  const { root, log } = args;
  const path = args.journalPath;
  const journal = readJournal(path);
  if (journal === null) return false;
  const updaters = journal.updaters.map((id) => {
    const updater = args.updaterOf(id);
    if (updater === undefined)
      throw new Error(
        `An interrupted upgrade (pid ${journal.pid}, ${journal.startedAt}) moved ${id}'s files, which this command cannot put back. ` +
          "Run `./equin deps upgrade --put-back`.",
      );
    return updater;
  });
  const files = restoreJournalFiles(root, journal);
  if (files.length > 0) {
    log(
      journal.restored === true
        ? `An upgrade (pid ${journal.pid}, started ${journal.startedAt}) died with its moves in place; its guard put back ${files.join(", ")} — re-syncing the installs.`
        : `An upgrade (pid ${journal.pid}, started ${journal.startedAt}) died with its moves in place — put back ${files.join(", ")}.`,
    );
    for (const updater of updaters) await updater.sync(root, log);
  }
  closeReceipt(journal);
  rmSync(path, { force: true });
  if (files.length > 0) log("Put back.");
  return true;
}

const GUARD_SCRIPT =
  "plugins/infra/plugins/deps/plugins/updates/scripts/put-back-guard.ts";

/**
 * The Bun this process runs on, to start the guard on. Linux spells an
 * executable whose name was renamed over `<path> (deleted)`, and Bun's
 * `process.execPath` with it (a re-cloned `equin · <verb>` does that), which
 * spawns ENOENT; `/proc/self/exe` execs the running file whatever became of
 * its name (as packages/flock's `waitForFlock` does).
 */
const SELF_EXE =
  process.platform === "linux" ? "/proc/self/exe" : process.execPath;

/**
 * Start the put-back guard for the run holding this checkout's upgrade lock
 * (call after {@link holdUpgradeLock}). Double-forked: the guard's `start`
 * role starts its `watch` role in a session of its own and exits, so the
 * watcher is re-parented to launchd — no signal to this run's process group
 * and no kill that walks this run's process tree reaches it. It outlives this
 * process by design and exits as soon as this process has ended. Resolves once
 * the watcher is started; a guard that cannot start throws (no run goes on
 * unguarded).
 */
export async function armPutBackGuard(paths: {
  root: string;
  lock: string;
  journal: string;
  log: AppPath;
  /** What re-syncs the installs: `./equin deps upgrade --put-back` in `root`. */
  putBack: readonly string[];
}): Promise<void> {
  const log = openOwnedFdSync(paths.log, "a");
  const starter = spawn(
    SELF_EXE,
    [
      scriptPath(GUARD_SCRIPT),
      "start",
      paths.root,
      paths.lock,
      paths.journal,
      String(process.pid),
      "--",
      ...paths.putBack,
    ],
    {
      argv0: process.execPath,
      cwd: paths.root,
      env: process.env,
      detached: true,
      stdio: ["ignore", log.fd, log.fd],
    },
  );
  // The starter (and the watcher after it) hold their own copies.
  log.close();
  const code = await new Promise<number | null>((resolve, reject) => {
    starter.on("error", reject);
    starter.on("exit", (c) => resolve(c));
  });
  if (code !== 0)
    throw new Error(
      `The put-back guard did not start (exit ${code}); see ${paths.log}. Nothing was moved.`,
    );
}

import { renameSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  existsSync,
  readFileSync,
} from "@plugins/packages/plugins/timed-fs/core";

/**
 * The put-back journal's file half: read it, put its bytes back, close the
 * dead run's receipt — plain `node:fs` and JSON, nothing else.
 *
 * Kept this small on purpose: the put-back guard (`../../scripts/put-back-
 * guard.ts`) runs it BEFORE anything boots on the checkout. The tree it repairs
 * is the candidate's — a moved `mise.lock` (another Bun), a moved `bun.lock`
 * and its installs, possibly the very release that broke — so a put-back that
 * first started `./equin` there could fail on the breakage it exists to undo.
 * Only after the bytes are back does anything run on the tree (each updater's
 * `sync`, through `./equin deps upgrade --put-back`).
 */
export interface Journal {
  /** The run's receipt: an interrupted run's is stamped `aborted`. */
  receiptPath: string;
  /** The run that wrote it. */
  pid: number;
  startedAt: string;
  /** The bytes before the first move (`null`: absent), by repo-relative path; null until then. */
  files: Record<string, string | null> | null;
  /** The updaters whose installs follow the files (`sync`). */
  updaters: string[];
  /** The bytes are back already (the guard put them back); only `sync` is left. */
  restored?: boolean;
}

function isJournal(v: unknown): v is Journal {
  if (typeof v !== "object" || v === null) return false;
  const j = v as Record<string, unknown>;
  return (
    typeof j["receiptPath"] === "string" &&
    typeof j["pid"] === "number" &&
    typeof j["startedAt"] === "string" &&
    (j["files"] === null ||
      (typeof j["files"] === "object" &&
        Object.values(j["files"] as object).every(
          (c) => c === null || typeof c === "string",
        ))) &&
    Array.isArray(j["updaters"]) &&
    j["updaters"].every((u) => typeof u === "string") &&
    (j["restored"] === undefined || typeof j["restored"] === "boolean")
  );
}

export function writeAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp.${process.pid}`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  renameSync(tmp, path);
}

/** The journal at `path`, or null when there is none. A malformed one throws. */
export function readJournal(path: string): Journal | null {
  if (!existsSync(path)) return null;
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isJournal(parsed))
    throw new Error(
      `${path} is not a put-back journal: ${JSON.stringify(parsed).slice(0, 200)}`,
    );
  return parsed;
}

/** The journal's bytes back in `root` (a no-op once `restored`); returns the paths put back. */
export function restoreJournalFiles(root: string, journal: Journal): string[] {
  const files = journal.files === null ? [] : Object.entries(journal.files);
  if (journal.restored === true) return files.map(([rel]) => rel);
  for (const [rel, content] of files) {
    const file = join(root, rel);
    if (content === null) rmSync(file, { force: true });
    else writeFileSync(file, content);
  }
  return files.map(([rel]) => rel);
}

/** A dead run's receipt still `running`: it ends `aborted`, saying why. */
export function closeReceipt(journal: Journal): void {
  if (!existsSync(journal.receiptPath)) return;
  const receipt = JSON.parse(readFileSync(journal.receiptPath, "utf8")) as {
    pid?: number;
    verdict?: string;
  };
  // Another run's receipt since (the path is per updater set): not ours.
  if (receipt.pid !== journal.pid || receipt.verdict !== "running") return;
  const moved = journal.files !== null && Object.keys(journal.files).length > 0;
  writeAtomic(journal.receiptPath, {
    ...receipt,
    verdict: "aborted",
    error:
      `The run (pid ${journal.pid}) died before a verdict — killed, or its host went down. ` +
      (moved
        ? "Its moves were put back from its journal."
        : "It had moved nothing."),
    finishedAt: new Date().toISOString(),
  });
}

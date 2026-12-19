import {
  readText,
  relPath,
} from "@plugins/infra/plugins/paths/plugins/data-files/core";
import { systemOrigin } from "@plugins/infra/plugins/request-origin/core";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { sourceDigest } from "@plugins/packages/plugins/source-digest/server";
import { realpath } from "@plugins/packages/plugins/timed-fs/core";
import {
  journalChangesSince,
  journalCursor,
  type JournalCursor,
} from "@plugins/infra/plugins/file-watcher/server";
import { isAbsolute, join, relative, sep } from "node:path";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import { z } from "zod";
import { prototypesDir } from "@plugins/apps/plugins/prototypes/data-dirs";
import type { KeptScansStore, TreeChanges } from "../../server";
import { keptScanCode } from "../../shared/kept-scans";
import { keptScansFiles } from "../../server/internal/kept-scans-root";

/** A kept file nobody wrote for this long is code no backend runs any more. */
const STALE_MS = 7 * 24 * 60 * 60 * 1000;

const writer = systemOrigin("prototypes kept scans");

/**
 * The desktop's kept scans: `<digest>.json` in the cache root, the digest of
 * the scanning code (`keptScanCode`), so every checkout — main and each
 * worktree — reads only what its own code wrote, and two of them with the
 * same code share one file. Written whole and atomically by the mount.
 *
 * The journal is FSEvents' history over the prototypes dir (`infra/file-watcher`'s
 * `journalCursor` / `journalChangesSince`): a replay costs the whole volume's
 * events since the mark (~0.15 µs per event id, whatever the dir's own
 * activity), which is why main's `prototypes.checkpoint-records` job moves the
 * mark every few minutes. Fail-closed: where the journal cannot vouch (not
 * FSEvents, the dir replaced, the mark over a week old, dropped events, the
 * dir itself named) the records list the whole tree.
 *
 * Only main replaces a kept file: main's job is what moves the mark, and every
 * backend with the same scanning code shares the file, so a worktree's keep
 * would put its own mark — its boot's, never moved — over main's fresh one, and
 * main's next restart would replay hours of the volume's journal. A backend
 * other than main writes only the first file of its code (a worktree that
 * changed the scanning code); it reads whatever is kept, main's included.
 */
export const diskKeptScans: KeptScansStore = {
  async read() {
    const read = await readText(keptScansFiles, await fileOfThisCode());
    return read.kind === "missing" ? null : read.text;
  },
  async write(encoded) {
    const file = await fileOfThisCode();
    if (!isMain() && (await keptScansFiles.stat(file)).kind !== "missing")
      return;
    await keptScansFiles.write(file, encoded, { writer });
    await dropStale(file);
  },
  async mark() {
    const root = await treeRoot();
    if (root === null) return null;
    const cursor = await journalCursor(root);
    return cursor.kind === "cursor" ? JSON.stringify(cursor.cursor) : null;
  },
  async changedSince(mark) {
    const root = await treeRoot();
    if (root === null) return { kind: "unknown", reason: "the tree is gone" };
    const cursor: JournalCursor = CursorSchema.parse(JSON.parse(mark));
    // A mark of another root (the data dir moved) vouches for nothing here.
    if (cursor.root !== root)
      return { kind: "unknown", reason: `the mark is of ${cursor.root}` };
    const replay = await journalChangesSince(cursor, {
      // Every checkpoint commits under `_history/` (a git repo per prototype):
      // names no listing depends on.
      ignore: [join(root, "_history")],
    });
    if (replay.kind === "unknown") return replay;
    return topLevelNames(root, replay.paths);
  },
};

/** The journal mark as `mark` writes it: file-watcher's `JournalCursor`. */
const CursorSchema = z.object({
  root: z.string(),
  dev: z.number(),
  ino: z.number(),
  eventId: z.string(),
  takenAt: z.number(),
  snapshot: z.string(),
});

/**
 * The prototypes dir by its real path — what FSEvents names (the journal
 * refuses a root that is not its own real path). `null` while there is no
 * such dir (a restore replacing it): no journal to keep a mark in, the records
 * list it as it is.
 */
async function treeRoot(): Promise<string | null> {
  try {
    return await realpath(prototypesDir.path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/** The top-level entries `paths` fall under; the root itself named is a change the names cannot say. */
export function topLevelNames(
  root: string,
  paths: readonly string[],
): TreeChanges {
  const names = new Set<string>();
  for (const path of paths) {
    const rel = relative(root, path);
    if (rel === "")
      return { kind: "unknown", reason: "the journal names the tree's root" };
    if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
      throw new Error(`the journal of ${root} named ${path}, outside it`);
    names.add(rel.split(sep)[0]!);
  }
  return { kind: "changed", names };
}

async function fileOfThisCode() {
  return relPath(`${await sourceDigest([keptScanCode])}.json`);
}

/** Drop every other code's file unwritten for {@link STALE_MS}. */
async function dropStale(current: ReturnType<typeof relPath>): Promise<void> {
  const listed = await keptScansFiles.list(relPath());
  if (listed.kind === "missing") return;
  // Against the files' mtimes, which are wall instants.
  const now = wallNow("retention");
  for (const entry of listed.entries) {
    if (entry.kind !== "file" || !entry.name.endsWith(".json")) continue;
    if (entry.name === current || now - entry.mtimeMs < STALE_MS) continue;
    await keptScansFiles.remove(relPath(entry.name), {
      writer,
      recursive: false,
    });
  }
}

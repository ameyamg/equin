import {
  readText,
  relPath,
} from "@plugins/infra/plugins/paths/plugins/data-files/core";
import { systemOrigin } from "@plugins/infra/plugins/request-origin/core";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { sourceDigest } from "@plugins/packages/plugins/source-digest/server";
import type { KeptScansStore } from "../../server";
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
 */
export const diskKeptScans: KeptScansStore = {
  async read() {
    const read = await readText(keptScansFiles, await fileOfThisCode());
    return read.kind === "missing" ? null : read.text;
  },
  async write(encoded) {
    const file = await fileOfThisCode();
    await keptScansFiles.write(file, encoded, { writer });
    await dropStale(file);
  },
};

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

import { unlink } from "node:fs/promises";
import type { AppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import {
  asNamespace,
  isNamespace,
} from "@plugins/infra/plugins/namespace/core";
import { worktreeArtifacts } from "@plugins/infra/plugins/paths/core";
import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import type { SlotHolderKind } from "@plugins/infra/plugins/git/plugins/main-slots/plugins/boot-lease/core";
import { GatewayDrainNoteSchema, type GatewayDrainNote } from "../../core";

// A backend's slow drain says what held it. The backend's own lease record
// cannot: the requests ended before it was stopped. The gateway, which waited
// on them, notes each drain of ≥ 1 s per backend pid in the namespace's data
// dir (gateway/drain_note.go); the reclaim attaches it to that backend's
// report, and deletes it with the drain record it was filed with.

/**
 * The note the gateway left for this holder's drain, or `null` when there is
 * none. A note from before the holder took its lease is another backend's
 * (its pid since reused — notes of drains under the report's threshold are
 * never read, only pruned): it is deleted, and `null`.
 */
export async function readGatewayDrainNote(holder: {
  kind: SlotHolderKind;
  label: string | null;
  pid: number;
  /** When the holder took its lease (`null`: not recorded). */
  acquiredAt: string | null;
}): Promise<{ file: AppPath; note: GatewayDrainNote } | null> {
  // A backend's label is the namespace it serves (server-core's serve.ts).
  if (holder.kind !== "backend" || holder.label === null) return null;
  if (!isNamespace(holder.label)) return null;
  const file = worktreeArtifacts.drainNote(
    asNamespace(holder.label),
    holder.pid,
  );
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  const note = GatewayDrainNoteSchema.parse(JSON.parse(text));
  if (
    holder.acquiredAt !== null &&
    note.startedAt < Date.parse(holder.acquiredAt)
  ) {
    await consumeGatewayDrainNote(file);
    return null;
  }
  return { file, note };
}

/** Deletes a note once the report it went into is filed (gone already: fine). */
export async function consumeGatewayDrainNote(file: AppPath): Promise<void> {
  try {
    await unlink(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}

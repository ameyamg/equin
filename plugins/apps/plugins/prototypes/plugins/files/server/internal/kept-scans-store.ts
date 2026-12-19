import { defineHostService } from "@plugins/framework/plugins/server-core/core";

/**
 * Where the records are kept across restarts (`shared/kept-scans.ts` encodes
 * them): one slot per scanning code, so a scan read by other code is never
 * handed back — and the tree's change journal, which says which folders moved
 * since the records were kept, so a restart re-lists those and nothing else.
 *
 * Two providers: the desktop's is a file per code digest in a cache dir, its
 * journal FSEvents' history (`machine/internal/kept-scans.ts`); a browser host
 * keeps nothing and has no journal (`plugins/no-kept-scans`) — nothing of it
 * outlives the page.
 */
export interface KeptScansStore {
  /**
   * What {@link write} kept last under this process's code, `null` when
   * nothing was (none yet, or only by other code).
   */
  read(): Promise<string | null>;
  /** Keep `encoded` in place of what was kept under this process's code. */
  write(encoded: string): Promise<void>;
  /**
   * The tree's change journal now, as an opaque mark — taken BEFORE the
   * listings it vouches for. `null` when this host has no journal for the
   * tree (a browser host; the tree off the user's volume): every load then
   * lists the whole tree.
   */
  mark(): Promise<string | null>;
  /**
   * The top-level entries of the tree (by name, `_`-dirs included) the journal
   * names since `mark` — or `unknown` whenever it cannot vouch for that (too
   * old, the tree replaced, events dropped): the caller then lists the whole
   * tree. A name may be named although nothing in it changed.
   */
  changedSince(mark: string): Promise<TreeChanges>;
}

export type TreeChanges =
  | { kind: "changed"; names: ReadonlySet<string> }
  | { kind: "unknown"; reason: string };

export const PrototypeKeptScans = defineHostService<KeptScansStore>(
  "prototypes.kept-scans",
);

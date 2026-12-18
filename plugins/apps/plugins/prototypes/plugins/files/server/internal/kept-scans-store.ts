import { defineHostService } from "@plugins/framework/plugins/server-core/core";

/**
 * Where the records' scans are kept across restarts (`shared/kept-scans.ts`
 * encodes them): one slot per scanning code, so a scan read by other code is
 * never handed back.
 *
 * Two providers: the desktop's is a file per code digest in a cache dir
 * (`machine/internal/kept-scans.ts`); a browser host keeps nothing
 * (`plugins/no-kept-scans`) — nothing of it outlives the page.
 */
export interface KeptScansStore {
  /**
   * What {@link write} kept last under this process's code, `null` when
   * nothing was (none yet, or only by other code).
   */
  read(): Promise<string | null>;
  /** Keep `encoded` in place of what was kept under this process's code. */
  write(encoded: string): Promise<void>;
}

export const PrototypeKeptScans = defineHostService<KeptScansStore>(
  "prototypes.kept-scans",
);

import { defineDataDir } from "@plugins/infra/plugins/paths/core";

/**
 * The prototypes list's per-folder scans, kept across restarts: one file per
 * digest of the scanning code (`<digest>.json`), each holding every folder's
 * scan under its listing key (`shared/kept-scans.ts`).
 *
 * `cache`, and genuinely so: losing it costs one read of every folder's bytes
 * in the next list, never a wrong answer — a scan is handed back only under
 * the code digest and listing key it was read under. Host-global like the
 * tree it describes; a file unwritten for a week (code no backend runs any
 * more) is dropped by the next write.
 */
export const keptScansDir = defineDataDir({
  kind: "cache",
  name: "prototypes-scans",
  owner: "apps/prototypes/files",
  description:
    "The prototypes list's per-folder scans, kept across restarts — one file per digest of the scanning code",
  reclaim: { kind: "safe" },
});

export default [keptScansDir];

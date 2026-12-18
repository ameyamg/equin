import { defineFileRoot } from "@plugins/infra/plugins/paths/plugins/data-files/server";

/**
 * The kept scans' cache (`cache/prototypes-scans`, this plugin's
 * `data-dirs/`) as a file root, bound on the desktop by `../../machine` — the
 * only host that keeps scans (`machine/internal/kept-scans.ts`). Unwatched:
 * only this plugin writes it, and a scan is read back once, at the first load.
 */
export const keptScansFiles = defineFileRoot({
  id: "apps.prototypes.kept-scans",
  dir: "cache/prototypes-scans",
});

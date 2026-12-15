import { defineDataDir } from "@plugins/infra/plugins/paths/core";

/**
 * Tombstones of directories whose last known declarer was removed: one
 * `<kind>~<name>.json` per key, written by `removeWorktreeSpec` and settled
 * by main's boot (quarantined into `deprecated/` after the grace period, or
 * dropped once declared again). See `core/internal/data-dirs-manifest.ts`.
 */
export const orphanedDataDirs = defineDataDir({
  kind: "state",
  name: "orphaned-data-dirs",
  owner: "infra/paths",
  description:
    "Tombstones of data dirs whose last declaring namespace was removed, settled by main's boot (quarantined into deprecated/ after a week unowned)",
  // Losing them loses only the grace record: an orphan then reads as an
  // ordinary undeclared one until a removal records it again.
  reclaim: { kind: "safe" },
});

export default [orphanedDataDirs];

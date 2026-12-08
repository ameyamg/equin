import type { IdChipSurface } from "@plugins/active-data/plugins/id-chip/core";

/** Where a privileged grant chip belongs — read by BOTH halves, so they cannot disagree. */
export const PRIVILEGED_GRANT_CHIP_SURFACES: readonly IdChipSurface[] = [
  "transcript",
];

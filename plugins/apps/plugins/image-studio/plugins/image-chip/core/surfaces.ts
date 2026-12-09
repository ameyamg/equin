import type { IdChipSurface } from "@plugins/active-data/plugins/id-chip/core";

/** Where an image chip belongs — read by BOTH halves, so they cannot disagree. */
export const IMAGE_CHIP_SURFACES: readonly IdChipSurface[] = ["transcript"];

import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

/**
 * The DataView vars script writes, with their reach. Their spellings for a
 * `var(…)` read stay in `core` (`DATA_VIEW_HEADER_OFFSET_VAR`, …); every
 * write goes through these handles.
 */

/** `DATA_VIEW_HEADER_OFFSET_VAR`: where sticky content below pins. */
export const headerOffsetVar = defineScriptVar({
  name: "--dv-header-offset",
  reach: "subtree",
  why: "written on the view root / a section body, read by every sticky header, row and table header inside it (top: var(--dv-header-offset)), and by other plugins' content inside the view (places' chip rail)",
});

/** `DATA_VIEW_SECTION_OFFSET_VAR`: where an open row pins inside its group. */
export const sectionOffsetVar = defineScriptVar({
  name: "--dv-section-offset",
  reach: "subtree",
  why: "written on a group's body, read by the open rows inside it (open-row-top.ts)",
});

/** `DATA_VIEW_MEASURE_VAR`: the column a band surface's body is drawn in. */
export const measureVar = defineScriptVar({
  name: "--dv-measure",
  reach: "subtree",
  why: "written on the band surface, read by the centred body column inside it (max-w-(--dv-measure)) and by band content that lines up with that column",
});

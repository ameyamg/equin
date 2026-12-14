import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/section-picker.css"],
    kind: "local-part",
    part: "SectionPicker",
    tried: [
      {
        part: "primitives/tree",
        lacks:
          "the tree's rows are its own renderer's; a section line is a hover pill bleeding past the column, with a fold caret, a tri-state box, the title, a known bar and its percentage in fixed tracks",
      },
      {
        part: "primitives/css/grid",
        lacks:
          "Grid's tracks are equal (cols) or sized from one cell width; a section line is five unequal tracks (18px, 20px, the title, 84px, 38px) shared by every level through subgrid",
      },
    ],
    reason:
      "The section picker's lines (prototype proto-1796941087-qzib19, .tn): each a hover pill bleeding past the column by its own inset, a level's caret and tri-state box indented under its parent's — a picker row no tree part draws.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/face-picker.css"],
    kind: "local-part",
    part: "FacePicker",
    tried: [
      {
        part: "primitives/css/grid",
        fits: "task-1797258516-nq70lu",
      },
      {
        part: "primitives/css/cluster",
        fits: "task-1797258516-nq70lu",
      },
    ],
    reason:
      "The Show / Recall rows (prototype proto-1796941087-qzib19, .pair): a two-column grid of a side's label and its face pills, set 16px under the section tree — a labelled chip grid no shared part draws.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/preset-bar.css"],
    kind: "local-part",
    part: "PresetBar",
    tried: [
      {
        part: "primitives/css/cluster",
        fits: "task-1797258519-67zi46",
      },
      {
        part: "primitives/css/ui-kit",
        fits: "task-1797258519-67zi46",
      },
    ],
    reason:
      "The presets row (prototype proto-1796941087-qzib19, .presets / .preset): pills of two buttons (apply with its known share, delete), a dashed Save pill and the name field that replaces it, 12px above the section tree — a chip no shared part draws.",
  },
] satisfies Exemptions;

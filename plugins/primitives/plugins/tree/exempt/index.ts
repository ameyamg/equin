import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "data-view/no-adhoc-row-list",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "These primitives ARE the row-rendering machinery (DataView's own list/table/tree views, the tree primitive, and the reorder editor), so mapping into <Row> is their implementation.",
  },
  {
    rule: "sortable-list/no-raw-dnd-kit",
    paths: ["web"],
    kind: "sanctioned",
    reason:
      "The other drag primitives, which resolve drops to ranks themselves: flat rank reorder (sortable, `CSS.Translate` only) and the tree (a `DragOverlay` chip, so nothing scales).",
  },
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/internal/tree-disclosure-toggle.tsx"],
    kind: "sanctioned",
    reason:
      "The tree's disclosure toggle: the tree draws its rows through row-fold, so the aria-expanded it writes from isOpen names a fold the tree itself draws.",
  },
] satisfies Exemptions;

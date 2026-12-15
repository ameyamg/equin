import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "hover-reveal-safety/no-hover-only-reveal",
    paths: ["web/components/list-view.tsx"],
    kind: "sanctioned",
    reason:
      "No flaw: the hover reveal is the mouse path only. On touch the box is never rendered (useSelectionBoxShown: a long-press selects, the row's tint marks it), so nothing hidden is ever drawn there; the lint reads class strings and cannot see the render gate.",
  },
  {
    rule: "react-compiler:no-silent-skips",
    paths: ["web/components/use-slot-widths.ts"],
    kind: "debt",
    task: "task-1795087496-4w8ni5",
    reason:
      "Left uncompiled by the React Compiler — useSlotWidths (unsupported syntax: Handle ??= operators in AssignmentExpression).",
  },
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/fold-row.tsx", "web/components/list-view.tsx"],
    kind: "sanctioned",
    reason:
      "The list view's fold rows and row details: the list owns the fold (row-fold / FoldMotion) its triggers name.",
  },
] satisfies Exemptions;

import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/nested-table-view.tsx"],
    kind: "sanctioned",
    reason:
      "The nested table's row disclosure: DataTable folds the rows (row-fold over openKeys) this trigger names.",
  },
] satisfies Exemptions;

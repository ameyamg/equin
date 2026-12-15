import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "focus-scope/portal-is-a-focus-scope",
    paths: ["web/internal/create-portal.tsx"],
    kind: "sanctioned",
    reason:
      "The scoped createPortal itself: the one place react-dom's createPortal is called, its content wrapped in a FocusBoundary.",
  },
] satisfies Exemptions;

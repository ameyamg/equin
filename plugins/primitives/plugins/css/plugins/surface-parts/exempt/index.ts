import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "rail:tokens-only-shrink",
    paths: ["exhibits/internal/protocol-parity.tsx"],
    kind: "sanctioned",
    reason:
      "The edge protocol's parity proof: it writes every rail region class, and the rail's formulas, to measure them against the surface parts' variables. It is deleted with the rail.",
  },
] satisfies Exemptions;

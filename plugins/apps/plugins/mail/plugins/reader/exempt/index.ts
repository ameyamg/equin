import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "billing:no-undeclared-host",
    paths: ["machine/internal/image.ts"],
    kind: "sanctioned",
    reason:
      "The SVG XML namespace (www.w3.org/2000/svg): an identifier, never fetched.",
  },
] satisfies Exemptions;

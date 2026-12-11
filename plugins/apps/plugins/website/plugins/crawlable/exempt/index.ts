import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "billing:no-undeclared-host",
    paths: ["server/internal/render.ts"],
    kind: "sanctioned",
    reason:
      "The sitemap XML namespace (www.sitemaps.org/schemas/sitemap/0.9): an identifier, never fetched.",
  },
] satisfies Exemptions;

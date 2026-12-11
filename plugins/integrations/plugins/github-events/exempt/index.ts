import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "billing:no-undeclared-host",
    paths: ["machine/internal/gh.ts"],
    kind: "sanctioned",
    reason:
      "Names the URL GitHub's forwarder hooks point at (webhook-forwarder.github.com), to match a stale hook by its config.url and delete it through `gh api`: compared, never fetched.",
  },
] satisfies Exemptions;

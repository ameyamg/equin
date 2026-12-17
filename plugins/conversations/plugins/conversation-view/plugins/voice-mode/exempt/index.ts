import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "e2e-harness/no-request-interception",
    paths: ["e2e/scripted-reply.ts"],
    kind: "sanctioned",
    reason:
      "Stands in for the local speech host, a machine daemon (MLX on Apple Silicon) the test must not depend on: the page's one-shot speak socket is answered by the script so the sentences reaching `say` can be recorded. No live read is intercepted and no failure is staged, so nothing files a report.",
  },
] satisfies Exemptions;

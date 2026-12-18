import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "e2e-harness/no-request-interception",
    paths: ["e2e/scripted-reply.ts", "e2e/voice-pick.ts"],
    kind: "sanctioned",
    reason:
      "Stands in for the local speech host, a machine daemon (MLX on Apple Silicon) the test must not depend on: the page's one-shot speech sockets are answered by the script — the sentences reaching `say` recorded, the words a transcribe session reports scripted — so the turn sent and the reply said can be checked. No live read is intercepted and no failure is staged, so nothing files a report.",
  },
] satisfies Exemptions;

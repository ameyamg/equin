import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "e2e-harness/no-request-interception",
    paths: ["e2e/scripted-reply.ts", "e2e/voice-pick.ts", "e2e/home-start.ts"],
    kind: "sanctioned",
    reason:
      "Stands in for the local speech host, a machine daemon (MLX on Apple Silicon) the test must not depend on: the page's one-shot speech sockets are answered by the script — the sentences reaching `say` recorded, the words a transcribe session reports scripted — so the turn sent and the reply said can be checked. No live read is intercepted and no failure is staged, so nothing files a report.",
  },
  {
    rule: "page-hosts-on-demand",
    paths: ["web/index.ts"],
    kind: "sanctioned",
    reason:
      "Absent from the standalone website by design: VoiceStartHost is the ear of a conversation started by voice, which needs this computer's speech host (MLX dictation and voice) — a public site's live demo has none, so its Home wave could never open a microphone there.",
  },
] satisfies Exemptions;

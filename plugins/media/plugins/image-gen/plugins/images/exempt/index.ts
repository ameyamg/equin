import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "no-raw-websocket",
    paths: ["e2e/generate-image-tool.ts"],
    kind: "sanctioned",
    reason:
      "A script run under bun, not a browser tab: it proves the gallery's count is pushed live by holding the tuple on its own raw socket and seeing the update frame (SharedWebSocket is a browser SharedWorker primitive).",
  },
] satisfies Exemptions;

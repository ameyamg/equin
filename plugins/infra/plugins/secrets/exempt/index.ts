import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "paths:no-hardcoded-paths",
    paths: ["central/index.ts"],
    kind: "sanctioned",
    reason:
      "Display-only string: the `~/\u2026` spelling inside the plugin's own description metadata \u2014 prose a person reads, never a path anything resolves.",
  },
  {
    rule: "spawn-safety/no-raw-bun-spawn",
    paths: ["central/internal/agent-runs.ts"],
    kind: "sanctioned",
    reason:
      "`ssh-add -` must read a sealed SSH private key over a stdin PIPE: spawnCaptured delivers stdin through a temp file, which would put the key on disk — the thing agent runs exist to avoid. stdout is ignored and stderr goes to an OwnedFd file, so no piped output exists for the exit-during-pull race.",
  },
] satisfies Exemptions;

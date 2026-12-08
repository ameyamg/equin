import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "paths:no-hardcoded-paths",
    paths: ["core/internal/window-gate.ts", "core/internal/window-scripts.ts"],
    kind: "sanctioned",
    reason:
      "Text of scripts converge installs on the deployed Ubuntu box (python3's shebang, systemctl in a sudoers line, which sudo matches by absolute path): paths on that box, never resolved on this machine.",
  },
  {
    rule: "python/no-system-python",
    paths: ["core/internal/window-gate.ts"],
    kind: "sanctioned",
    reason:
      "window-gate's shebang names the deployed Ubuntu box's own python3 (base image, root-owned), where converge installs it; nothing runs it on this machine (its test runs it under a uv-managed interpreter).",
  },
] satisfies Exemptions;

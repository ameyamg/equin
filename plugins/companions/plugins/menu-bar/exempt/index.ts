import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "gateway-port:no-port-literal",
    paths: ["rust/src/gateway.rs"],
    kind: "sanctioned",
    reason:
      "LEGACY_PORT: the port of an install that has not moved off 9000 yet (no port file), the helper's one spelling of it — Rust cannot import the TypeScript owner.",
  },
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: ["."],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Not migrated to surface parts yet: 1 file states its own insets (padding or margin classes, rail-*, <Inset>). The entry goes when this app is built from parts.",
  },
] satisfies Exemptions;

import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "boundaries/no-platform-api",
    paths: ["server/internal/cargo-updater.ts"],
    kind: "debt",
    task: "task-1792338443-riwqev",
    reason: "not yet split into server/ + machine/",
  },
  {
    rule: "repo-walk-safety/no-adhoc-repo-listing",
    paths: ["server/internal/cargo-updater.ts"],
    kind: "sanctioned",
    reason:
      "Finds the rust/ crates (pathspec-scoped) for an upgrade op, which holds no file set.",
  },
  {
    rule: "billing:no-undeclared-host",
    paths: ["server/internal/cargo-updater.ts"],
    kind: "sanctioned",
    reason:
      "Cargo.lock's source id for crates.io (registry+https://github.com/rust-lang/crates.io-index), compared with each package's `source`: an identifier, never fetched. The host this file does fetch (crates.io) is declared by this plugin's crates-io service.",
  },
] satisfies Exemptions;

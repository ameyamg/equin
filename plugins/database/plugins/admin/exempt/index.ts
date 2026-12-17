import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "boundaries/no-platform-api",
    paths: [
      "server/internal/backup.ts",
      "server/internal/fork.ts",
      "server/internal/pool.ts",
      "server/internal/relocale.ts",
      "server/internal/temp-name.ts",
    ],
    kind: "debt",
    task: "task-1792338443-riwqev",
    reason: "not yet split into server/ + machine/",
  },
  {
    rule: "sql-writes:fit:dynamic",
    paths: ["server/internal/fork-settle.ts"],
    kind: "sanctioned",
    reason:
      "A generator over declarations: SettleOnFork names its table and column as data (a contributed drizzle column, written down by the build), so the fork's UPDATE spells them from that data, not from source.",
  },
  {
    rule: "sql-writes:fit:hand-written",
    paths: ["server/internal/fork-settle.ts"],
    kind: "sanctioned",
    reason:
      "The fork settles a declared column of whatever table a plugin names, on the temp database before it is published — a generator over SettleOnFork declarations, not a write to a table this plugin declares.",
  },
] satisfies Exemptions;

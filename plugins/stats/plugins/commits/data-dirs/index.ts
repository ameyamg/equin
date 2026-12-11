import { defineDataDir } from "@plugins/infra/plugins/paths/core";

/**
 * RETIRED: where the main checkout's parsed commit history was kept (one JSON
 * file per excluded-paths filter) before the line stats moved to the database
 * (`stats_commit_lines`). Nothing reads or writes it; main's boot warm-up
 * (`machine/internal/ingest.ts`) deletes it. Declared until every host has
 * run that warm-up, so a leftover directory is not reported as an orphan.
 */
export const commitHistoryDir = defineDataDir({
  kind: "cache",
  name: "stats-commit-history",
  owner: "stats/commits",
  description:
    "Retired: the commit history files the lines-changed charts read before their line stats moved to the database; deleted by main's boot warm-up",
  reclaim: { kind: "safe" },
});

export default [commitHistoryDir];

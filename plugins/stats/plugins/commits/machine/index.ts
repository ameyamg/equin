import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  commitsCountsByCategoryServed,
  commitsCountsServed,
  commitsLinesByExtServed,
  commitsLinesServed,
} from "./internal/served";
import { commitLinesAtBoot } from "./internal/ingest";

export default {
  description:
    "Commit stats, desktop-only half: the commit-count and lines-changed live values, series over `git log` of the main checkout (a host without the computer answers them unavailable). Each commit's line stats are diffed once into stats_commit_lines — at main's boot for the commits since, or by the first read at a newer tip — so a chart is one grouped DB read.",
  register: [commitLinesAtBoot],
  contributions: [
    ...commitsCountsServed.declare,
    ...commitsCountsByCategoryServed.declare,
    ...commitsLinesServed.declare,
    ...commitsLinesByExtServed.declare,
  ],
} satisfies MachinePluginDefinition;

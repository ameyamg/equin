import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { HealthReport } from "@plugins/shell/plugins/health-report/web";
import { BoxOsDetail, useBoxOsRows } from "./components/os-row";

export default {
  description:
    "The health report's server OS rows: one per registered server (\"<server> · OS\"), from its last probe — critical for a reboot pending over 30 days or a release within 30 days of (or past) the end of standard support; attention for a reboot pending 8 days (the weekly reboot window and a day), security updates waiting 2 days, apt's lists 2 days stale, Caddy behind a week, standard support ending within 180 days or updates unreadable; info while each is still in its grace; ok when the box is up to date (other updates waiting named in the summary); unknown, saying why, when unreadable (no inspect key, no pinned host key, SSH failing); not-applicable when never checked here (only main runs the check, so a worktree's or a demo's dot never greys for it); a reading over a day old keeps its verdict and says its age; absent for a demo's stand-in. Expanded: every fact the probe read and Check now.",
  contributions: [
    HealthReport.Row({
      kind: "set",
      id: "box-os",
      title: "Server OS",
      useRows: useBoxOsRows,
      component: BoxOsDetail,
    }),
  ],
} satisfies PluginDefinition;

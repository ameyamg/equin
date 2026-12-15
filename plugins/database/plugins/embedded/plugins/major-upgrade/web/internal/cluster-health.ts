import {
  ownFailure,
  type HealthStatus,
} from "@plugins/shell/plugins/health-report/web";
import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";
import { describeDowntime, type ClusterStatus } from "../../core";

/**
 * The Database cluster row, from the cluster status (pure):
 *
 * - a window open → `info`, pulsing: "Migrating PostgreSQL 18 → 19 (about 3 minutes) — <step>";
 * - a failure mark → `attention`: the step that failed, the major the cluster
 *   stayed on, and `--retry` (a revert reads as such — the user chose it);
 * - a block → `attention`: why, and `--check`;
 * - a committed upgrade whose old dir is kept → `info`: "PostgreSQL 19 —
 *   upgraded from 18 on …; 18's data kept until …" (pulsing while the
 *   statistics pass runs);
 * - a cluster behind the declared major with none of the above → `info`:
 *   the upgrade is pending (main's next convergence runs it);
 * - otherwise `ok`: "PostgreSQL 18".
 */
export function clusterHealth(
  s: ClusterStatus,
  fmt: DateFormatter,
): HealthStatus {
  const { status } = s;
  if (status?.state === "upgrading")
    return {
      state: "info",
      title: `Migrating PostgreSQL ${status.from} → ${status.to}`,
      summary: `${describeDowntime(status.estimateSeconds)} offline in all — now: ${status.step}`,
      transitioning: true,
    };
  if (s.failure !== null) {
    const f = s.failure;
    if (f.step === "reverted")
      return {
        state: "attention",
        causedBy: ownFailure,
        summary: `Reverted from PostgreSQL ${f.to} to ${f.from} on ${fmt.date(new Date(f.at))}; it will not upgrade again on its own — \`./equin db upgrade --retry\` does`,
      };
    return {
      state: "attention",
      causedBy: ownFailure,
      title: `PostgreSQL ${f.from} → ${f.to} upgrade failed`,
      summary: `At "${f.step}" on ${fmt.date(new Date(f.at))}: ${f.error.split("\n", 1)[0]} — the cluster stays on PostgreSQL ${s.clusterMajor ?? f.from}. Fix it, then \`./equin db upgrade --retry\` (Debug → Reports has the pg-major-upgrade-failed report)`,
    };
  }
  if (s.blocked !== null)
    return {
      state: "attention",
      causedBy: ownFailure,
      title: `PostgreSQL ${s.blocked.from} → ${s.blocked.to} upgrade blocked`,
      summary: `${s.blocked.why} — \`./equin db upgrade --check\` shows the plan`,
    };
  const major = s.clusterMajor;
  if (major === null)
    return {
      state: "ok",
      summary: "No cluster yet: its first start creates one",
    };
  if (
    status?.state === "committed" &&
    status.to === major &&
    status.oldDirDeletedAt === null
  ) {
    const analyzing =
      status.analyze === "pending" || status.analyze === "running";
    return {
      state: "info",
      title: `PostgreSQL ${major}`,
      summary:
        `Upgraded from ${status.from} on ${fmt.date(new Date(status.at))}; ${status.from}'s data kept until ${fmt.date(new Date(status.oldDirDeleteAfter))}` +
        (analyzing
          ? " — updating planner statistics"
          : status.analyze === "failed"
            ? " — the planner statistics pass failed (Debug → Queue)"
            : ""),
      ...(analyzing ? { transitioning: true } : {}),
    };
  }
  if (major < s.declaredMajor)
    return {
      state: "info",
      title: `PostgreSQL ${major}`,
      summary: `Upgrade to ${s.declaredMajor} pending: main's next deploy runs it`,
    };
  return { state: "ok", summary: `PostgreSQL ${major}` };
}

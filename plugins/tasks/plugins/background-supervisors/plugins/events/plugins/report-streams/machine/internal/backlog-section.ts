import { and, eq, inArray } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { reportIdKind } from "@plugins/reports/core";
import { _reports, reportHasLiveOwner } from "@plugins/reports/server";
import { _supervisorEventMessages } from "@plugins/tasks/plugins/background-supervisors/plugins/events/server";
import { BacklogSection } from "@plugins/tasks/plugins/background-supervisors/plugins/sessions/server";
import {
  collectDelivered,
  deliveredMatches,
  formatDelivered,
} from "./delivered";
import { STREAM_OF } from "./streams";

const REPORT_STREAMS: ReadonlySet<string> = new Set(
  Object.values(STREAM_OF).filter((s): s is string => s !== null),
);

/**
 * The reports a role's kept messages delivered (sent into its session, filed
 * in its backlog, or briefed into a session they launched — never a dropped
 * one) that still need someone: open or regressed, not noise, no live task.
 * Read with the role's backlog, so "is this already tracked?" finds a report
 * the role was told about but never filed.
 */
export const deliveredReportsSection = BacklogSection({
  id: "delivered-reports",
  async read(roleId, query) {
    const m = _supervisorEventMessages;
    const messages = await db
      .select({ id: m.id, sentAt: m.sentAt, lines: m.lines })
      .from(m)
      .where(
        and(
          eq(m.roleId, roleId),
          inArray(m.outcome, ["sent", "filed", "launched"]),
        ),
      );
    const delivered = collectDelivered(messages, REPORT_STREAMS, (ref) =>
      reportIdKind.is(ref),
    ).filter((r) => query === null || deliveredMatches(r, query));
    if (delivered.length === 0) return null;
    const rows = await db
      .select({
        id: _reports.id,
        taskId: _reports.taskId,
        noise: _reports.noise,
        fixState: _reports.fixState,
      })
      .from(_reports)
      .where(
        inArray(
          _reports.id,
          delivered.map((r) => reportIdKind.key(r.reportId)),
        ),
      );
    const untaken = new Set<string>();
    for (const r of rows) {
      if (r.noise || (r.fixState !== "open" && r.fixState !== "regressed"))
        continue;
      if (await reportHasLiveOwner(r.taskId)) continue;
      untaken.add(r.id);
    }
    return formatDelivered(
      delivered.filter((r) => untaken.has(r.reportId)),
      query,
    );
  },
});

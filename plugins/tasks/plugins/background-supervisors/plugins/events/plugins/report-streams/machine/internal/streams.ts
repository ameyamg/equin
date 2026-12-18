import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@plugins/database/server";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { reportIdKind, type ReportCategory } from "@plugins/reports/core";
import {
  _reports,
  ReportKind,
  ReportRecorded,
  reportHasLiveOwner,
} from "@plugins/reports/server";
import { parseSavedSymbolName } from "@plugins/ui/plugins/icons/plugins/saved-names/core";
import { SupervisorEventStream } from "@plugins/tasks/plugins/background-supervisors/plugins/events/server";
import { publishSupervisorEvent } from "@plugins/tasks/plugins/background-supervisors/plugins/events/machine";

/**
 * The stream each report category feeds; `null` for a category no stream of
 * equin's carries: `project` — a registered project's failure, which its
 * kind's own plugin addresses to that project's role.
 */
export const STREAM_OF: Record<ReportCategory, string | null> = {
  error: "error-reports",
  "slow-op": "slow-op-reports",
  test: "broken-tests",
  harness: "harness-faults",
  project: null,
};

function streamOf(category: Exclude<ReportCategory, "project">): string {
  const id = STREAM_OF[category];
  if (id === null) throw new Error(`No report stream for "${category}".`);
  return id;
}

function kindsOf(category: ReportCategory): string[] {
  return ReportKind.getContributions()
    .filter((k) => k.meta.category === category)
    .map((k) => k.kind);
}

export const errorReportsStream = SupervisorEventStream({
  id: streamOf("error"),
  label: "Error reports",
  icon: parseSavedSymbolName("bug-report"),
  description: "Crashes, failed requests and broken invariants main records",
  kinds: () => kindsOf("error"),
});

export const slowOpReportsStream = SupervisorEventStream({
  id: streamOf("slow-op"),
  label: "Slow-op reports",
  icon: parseSavedSymbolName("speed"),
  description: "Stalls, slow interactions and blown budgets",
  kinds: () => kindsOf("slow-op"),
});

export const brokenTestsStream = SupervisorEventStream({
  id: streamOf("test"),
  label: "Broken tests",
  icon: parseSavedSymbolName("science"),
  description: "Tests failing on main (one report per broken file)",
  kinds: () => kindsOf("test"),
});

export const harnessFaultsStream = SupervisorEventStream({
  id: streamOf("harness"),
  label: "Harness faults",
  icon: parseSavedSymbolName("build"),
  description:
    "The agents' own tooling failing: a tool-call guard that crashed judging a call",
  kinds: () => kindsOf("harness"),
});

/**
 * Send one recorded report to its category's stream: one event per
 * occurrence, keyed by the report (its occurrences fold into one line).
 */
export const reportEventJob = defineJob({
  name: "supervisor-events.report",
  description:
    "Sends a recorded report to the supervisor its category's event stream is routed to.",
  hold: "seconds",
  input: z.object({ reportId: z.string() }),
  event: z.never(),
  dedup: "none",
  run: async ({ input }) => {
    const [row] = await db
      .select({
        id: _reports.id,
        kind: _reports.kind,
        message: _reports.message,
        data: _reports.data,
        taskId: _reports.taskId,
      })
      .from(_reports)
      .where(eq(_reports.id, reportIdKind.key(input.reportId)));
    if (!row) return; // deleted since (retention): nothing to tell
    // Owned since it was recorded (a task about its subject took it in the
    // meantime — a failed build's Investigate): someone is on it, not news.
    // A dropped task is no owner (`reportHasLiveOwner`, the one definition).
    if (await reportHasLiveOwner(row.taskId)) return;
    const spec = ReportKind.getContributions().find((k) => k.kind === row.kind);
    if (!spec) throw new Error(`No report kind "${row.kind}" is registered.`);
    const stream = STREAM_OF[spec.meta.category];
    // A category no stream carries: its kind's plugin delivers it itself.
    if (stream === null) return;
    await publishSupervisorEvent({
      stream,
      key: row.id,
      kind: row.kind,
      title: row.message,
      ref: row.id,
      // The kind says whether a person waited on its latest occurrence (a
      // click's request, not a restart burst); a kind that cannot tell is
      // background.
      waited: spec.waitedOn?.(spec.schema.parse(row.data)) ?? false,
    });
  },
});

export const reportRecordedToStreams = ReportRecorded({
  id: "tasks.background-supervisors.events.report-streams",
  onRecorded: (reportId) => void reportEventJob.enqueue({ reportId }),
});

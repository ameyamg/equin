import { ReportKind, type ReportRow } from "@plugins/reports/server";
import { SupervisorEventStream } from "@plugins/tasks/plugins/background-supervisors/plugins/events/server";
import { parseSavedSymbolName } from "@plugins/ui/plugins/icons/plugins/saved-names/core";
import {
  PROJECT_RUN_FAILED_KIND,
  PROJECT_RUNS_STREAM,
  projectRunFailedFingerprint,
  ProjectRunFailedPayloadSchema,
  renderProjectRunFailedTask,
} from "../../core";

/**
 * `project-run-failed`: a registered project's declared command fails on its
 * main. Category `project` — no equin stream carries it; the machine half
 * sends it to the project's own role (`projectRunsStream`).
 */
export const projectRunFailedKind = ReportKind({
  kind: PROJECT_RUN_FAILED_KIND,
  schema: ProjectRunFailedPayloadSchema,
  fingerprint: projectRunFailedFingerprint,
  meta: {
    tag: "[project-run-failed]",
    notif: "A project's command fails on its main",
    variant: "error",
    category: "project",
  },
  renderTask: (row: ReportRow) =>
    renderProjectRunFailedTask(
      row,
      ProjectRunFailedPayloadSchema.parse(row.data),
    ),
});

/**
 * Registered projects' failures, each addressed to its project's role (the
 * background supervisor whose own workspace is the project's repository) — never
 * routed: which role is the project's is the event's to say.
 */
export const projectRunsStream = SupervisorEventStream({
  id: PROJECT_RUNS_STREAM,
  label: "Project runs",
  icon: parseSavedSymbolName("terminal"),
  description:
    "A registered project's command failing on its main, sent to that project's own role",
  kinds: () => [PROJECT_RUN_FAILED_KIND],
  addressed: true,
});

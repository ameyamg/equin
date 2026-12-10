import { z } from "zod";
import {
  fieldsToZodObject,
  nullable,
  type FieldsRecord,
} from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import { idKindField } from "@plugins/ids/core";
import { ProjectRunResultSchema } from "./run-result";
import { projectRunIdKind } from "./id-kind";

/** Where a run ran: the project's own `main` checkout, or an attempt's. */
export const PROJECT_RUN_TARGETS = ["main", "attempt"] as const;
export type ProjectRunTarget = (typeof PROJECT_RUN_TARGETS)[number];

/**
 * Who asked: `land` (the check a land runs), `agent` (an agent's
 * `run_project_command`), `manual` (a person's Run), `app` (a person's build
 * of the app — Build, or Run on the command `app.build` names), `auto` (the
 * app's build main's advance started — `apps/projects/auto-build`).
 */
export const PROJECT_RUN_PURPOSES = [
  "land",
  "agent",
  "manual",
  "app",
  "auto",
] as const;
export type ProjectRunPurpose = (typeof PROJECT_RUN_PURPOSES)[number];

/**
 * The purposes that build the project's app — its releases. Only these runs
 * (on the project's main) are listed on the merged runs surface, as only
 * equin's builds are: a check, a test or a land's check is its
 * conversation's business (op-status), not a release.
 */
export const PROJECT_BUILD_PURPOSES = [
  "app",
  "auto",
] as const satisfies readonly ProjectRunPurpose[];

/**
 * - `running` — not finished (queued for its host grant, or running);
 * - `passed` / `failed` — the command exited 0 / non-zero (or its result file
 *   was not a result: a failure with the parse error);
 * - `timed-out` — killed at the declared bound;
 * - `canceled` — stopped on request;
 * - `crashed` — the runner itself died without recording an outcome (its
 *   message says why).
 */
export const PROJECT_RUN_STATUSES = [
  "running",
  "passed",
  "failed",
  "timed-out",
  "canceled",
  "crashed",
] as const;
export type ProjectRunStatus = (typeof PROJECT_RUN_STATUSES)[number];

/**
 * One run of a registered project's command: the run record the Runs list,
 * the agent tool's answer and a failure report read.
 *
 * - `checkout` — the absolute path the command ran in (the project's own for
 *   `main`, the attempt's worktree otherwise); `headSha` its HEAD at start.
 * - `opSlug` / `opId` — its op in the op log (`repo-<project>-<attempt|main>`).
 * - `logPath` — the command's stdout and stderr, merged.
 * - `result` — what the command wrote to `$EQUIN_RESULT`, when it wrote one.
 * - `message` — why a run that did not pass did not: the result's summary, a
 *   result-file parse error, the timeout, the runner's crash.
 * - `landedSha` — set when the land this check gated landed that commit.
 */
export const projectRunFields = {
  id: idKindField(projectRunIdKind),
  projectId: textField({ label: "Project" }),
  command: textField({ label: "Command" }),
  commandLine: textField({ label: "Command line" }),
  target: enumTextField(PROJECT_RUN_TARGETS, { label: "Target" }),
  purpose: enumTextField(PROJECT_RUN_PURPOSES, { label: "Purpose" }),
  attemptId: nullable(textField({ label: "Attempt" })),
  conversationId: nullable(textField({ label: "Conversation" })),
  checkout: textField({ label: "Checkout" }),
  headSha: textField({ label: "Commit" }),
  landedSha: nullable(textField({ label: "Landed" })),
  status: enumTextField(PROJECT_RUN_STATUSES, { label: "Status" }),
  exitCode: nullable(intField({ label: "Exit code" })),
  opSlug: textField({ label: "Op slug" }),
  opId: nullable(textField({ label: "Op" })),
  logPath: textField({ label: "Log" }),
  result: nullable(jsonField({ schema: ProjectRunResultSchema })),
  message: nullable(textField({ label: "Message" })),
  startedAt: dateField({ label: "Started" }),
  finishedAt: nullable(dateField({ label: "Finished" })),
} satisfies FieldsRecord;
export const projectRunsEntityRef = entityRef("project_runs", projectRunFields);
export const ProjectRunSchema = fieldsToZodObject(projectRunFields);
export type ProjectRun = z.infer<typeof ProjectRunSchema>;

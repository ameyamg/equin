import type { ToolCall } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import {
  ToolCode,
  ToolCodeEmpty,
  ToolSection,
} from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { FilePath } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/file-path/web";
import type {
  ProjectCommandAnswer,
  ProjectRunStatus,
} from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";
import { formatDuration } from "@plugins/fields/plugins/duration/core";
import {
  Badge,
  type BadgeVariant,
} from "@plugins/primitives/plugins/css/plugins/badge/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";

type FinishedRun = Extract<ProjectCommandAnswer, { kind: "finished" }>;

/** A project run's status as a status tone. */
const STATUS_TONE: Record<ProjectRunStatus, BadgeVariant> = {
  running: "live",
  passed: "success",
  failed: "failed",
  "timed-out": "failed",
  canceled: "faint",
  crashed: "failed",
};

const STATUS_LABEL: Record<ProjectRunStatus, string> = {
  running: "Running",
  passed: "Passed",
  failed: "Failed",
  "timed-out": "Timed out",
  canceled: "Canceled",
  crashed: "Crashed",
};

/** One tone-coloured pill: the outcome a row leads with. */
export function OutcomePill({
  tone,
  children,
}: {
  tone: BadgeVariant;
  children: React.ReactNode;
}) {
  return (
    <Badge variant={tone} shape="pill" className={rigidClass()}>
      {children}
    </Badge>
  );
}

export function RunStatusPill({ run }: { run: FinishedRun }) {
  return (
    <OutcomePill tone={STATUS_TONE[run.status]}>
      {STATUS_LABEL[run.status]}
      {run.exitCode !== null && run.status !== "passed"
        ? ` · exit ${run.exitCode}`
        : ""}
    </OutcomePill>
  );
}

/** Whether a finished run reads as a failure (the card's error tone). */
export function runFailed(run: FinishedRun): boolean {
  return STATUS_TONE[run.status] === "failed";
}

/** How long the call took, from its own and its result's timestamps. */
export function callDuration(event: ToolCall): string | null {
  if (!event.result) return null;
  const ms = Date.parse(event.result.at) - Date.parse(event.at);
  return Number.isFinite(ms) && ms >= 0 ? formatDuration(ms) : null;
}

/**
 * A finished project run, opened: the command line and run id, what it said
 * (its structured result, or why it did not pass), its output's tail, and its
 * log — the run's page, opened in the file preview.
 */
export function FinishedRunBody({ run }: { run: FinishedRun }) {
  return (
    <Stack gap="sm">
      <Cluster gap="sm" align="baseline">
        <Text as="span" variant="code" className="break-all">
          {run.commandLine}
        </Text>
        <Text as="span" variant="caption" tone="muted" className={rigidClass()}>
          {run.runId}
        </Text>
      </Cluster>
      {run.detail !== null && (
        <Text
          as="p"
          variant="caption"
          className={
            runFailed(run)
              ? "text-destructive whitespace-pre-wrap"
              : "whitespace-pre-wrap"
          }
        >
          {run.detail.text}
        </Text>
      )}
      {run.output !== null && (
        <ToolSection label="Output (tail)" copyText={run.output}>
          {run.output === "(no output)" ? (
            <ToolCodeEmpty>no output</ToolCodeEmpty>
          ) : (
            <ToolCode tone={runFailed(run) ? "error" : "default"}>
              {run.output}
            </ToolCode>
          )}
        </ToolSection>
      )}
      <Cluster gap="sm" align="baseline">
        <Text as="span" variant="caption" tone="muted" className={rigidClass()}>
          Log
        </Text>
        <FilePath filePath={run.logPath} />
      </Cluster>
    </Stack>
  );
}

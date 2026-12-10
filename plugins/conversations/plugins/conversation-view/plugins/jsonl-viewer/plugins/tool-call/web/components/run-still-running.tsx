import type { RunStillRunning } from "@plugins/infra/plugins/mcp/core";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { ToolCode, ToolSection } from "./tool-section";

/** The row's note for a run tool's call: still running, or waiting again. */
export function runToolNote(
  answer: RunStillRunning | null,
  resumedRunId: string | undefined,
): string | undefined {
  if (answer !== null) return "· still running";
  if (resumedRunId !== undefined) return `· waited on ${resumedRunId}`;
  return undefined;
}

/**
 * A run tool's (`Mcp.runTool`) "still running" answer, as every run tool's
 * card draws it: the run's id and why the call answered before it ended,
 * then where the run stands in the tool's words.
 */
export function RunStillRunningPart({ answer }: { answer: RunStillRunning }) {
  return (
    <Stack gap="sm">
      <Cluster gap="sm" align="baseline">
        <Badge variant="live" shape="pill" className={rigidClass()}>
          Still running
        </Badge>
        <Text as="span" variant="code" className={rigidClass()}>
          {answer.runId}
        </Text>
        <Text as="span" variant="caption" tone="muted">
          {answer.why.kind === "retired"
            ? "answered at once: equin's backend switched to new code — the run goes on"
            : `answered after ${answer.why.waitedMinutes} minutes of waiting — the run goes on`}
        </Text>
      </Cluster>
      {answer.standing !== "" && (
        <ToolSection label="So far" copyText={answer.standing}>
          <ToolCode>{answer.standing}</ToolCode>
        </ToolSection>
      )}
    </Stack>
  );
}

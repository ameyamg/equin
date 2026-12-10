import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import {
  RunStillRunningPart,
  runToolNote,
  ToolCallCard,
  ToolCode,
  ToolSection,
} from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import {
  LAND_CHECK_FAILED,
  readLandAnswer,
} from "@plugins/conversations/plugins/workspace/plugins/repo/core";
import { readProjectCommandAnswer } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import {
  callDuration,
  FinishedRunBody,
  OutcomePill,
} from "./project-run-parts";

/** `land`'s input, as its card draws it. */
export const LandInputSchema = z.looseObject({
  message: z.string(),
  runId: z.string().optional(),
});
type LandInput = z.infer<typeof LandInputSchema>;

function subjectOf(message: string): string {
  return message.split("\n", 1)[0]!.trim();
}

/** A refusal, read: a failed check is that check run's own answer. */
function readRefusal(message: string) {
  if (message.startsWith(LAND_CHECK_FAILED)) {
    const check = readProjectCommandAnswer(
      message.slice(LAND_CHECK_FAILED.length),
    );
    if (check.kind === "finished")
      return { kind: "check" as const, run: check };
  }
  return { kind: "other" as const, message };
}

export function LandView({ event, input }: ToolViewProps<LandInput>) {
  const answer = event.result ? readLandAnswer(event.result.content) : null;
  const still = answer?.kind === "still-running" ? answer : null;
  const refusal =
    answer?.kind === "refused" ? readRefusal(answer.message) : null;
  const duration = callDuration(event);
  const subject =
    answer?.kind === "landed" ? answer.subject : subjectOf(input.message);
  const pill =
    answer?.kind === "landed" ? (
      <OutcomePill tone="success">Landed</OutcomePill>
    ) : refusal !== null ? (
      <OutcomePill tone="failed">
        {refusal.kind === "check" ? "Check failed" : "Refused"}
      </OutcomePill>
    ) : answer?.kind === "crashed" ? (
      <OutcomePill tone="attention">Stopped</OutcomePill>
    ) : null;
  const note =
    runToolNote(still, input.runId) ??
    (answer?.kind === "landed"
      ? `· ${answer.projectName}'s main → ${answer.sha.slice(0, 10)}${duration !== null ? ` · ${duration}` : ""}`
      : duration !== null
        ? `· ${duration}`
        : undefined);
  return (
    <ToolCallCard
      event={event}
      leading={pill ?? undefined}
      summary={subject}
      note={note}
      isError={refusal !== null || undefined}
      defaultOpen={refusal?.kind === "other" || answer?.kind === "crashed"}
    >
      <Stack gap="sm">
        {answer?.kind === "landed" && (
          <Cluster gap="sm" align="baseline">
            <Text
              as="span"
              variant="caption"
              tone="muted"
              className={rigidClass()}
            >
              Main
            </Text>
            <Text as="span" variant="code" className="break-all">
              {answer.sha}
            </Text>
          </Cluster>
        )}
        {still !== null && <RunStillRunningPart answer={still} />}
        {refusal?.kind === "check" && <FinishedRunBody run={refusal.run} />}
        {refusal?.kind === "other" && (
          <Text
            as="p"
            variant="caption"
            className="text-destructive whitespace-pre-wrap"
          >
            {refusal.message}
          </Text>
        )}
        {answer?.kind === "crashed" && (
          <Text as="p" variant="caption" className="whitespace-pre-wrap">
            {`Land ${answer.landId} stopped before it said what it did (${answer.why}). Main may or may not have moved.`}
          </Text>
        )}
        {answer?.kind === "text" && (
          <Text as="p" variant="caption" className="whitespace-pre-wrap">
            {answer.text}
          </Text>
        )}
        {input.runId === undefined && (
          <ToolSection label="Commit message" copyText={input.message}>
            <ToolCode>{input.message}</ToolCode>
          </ToolSection>
        )}
      </Stack>
    </ToolCallCard>
  );
}

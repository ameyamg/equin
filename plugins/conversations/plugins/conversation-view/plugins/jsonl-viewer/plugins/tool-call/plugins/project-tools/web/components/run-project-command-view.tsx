import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import {
  RunStillRunningPart,
  runToolNote,
  ToolCallCard,
} from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { readProjectCommandAnswer } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  callDuration,
  FinishedRunBody,
  OutcomePill,
  RunStatusPill,
  runFailed,
} from "./project-run-parts";

/** `run_project_command`'s input, as its card draws it. */
export const RunProjectCommandInputSchema = z.looseObject({
  command: z.string().optional(),
  runId: z.string().optional(),
});
type RunProjectCommandInput = z.infer<typeof RunProjectCommandInputSchema>;

export function RunProjectCommandView({
  event,
  input,
}: ToolViewProps<RunProjectCommandInput>) {
  const answer = event.result
    ? readProjectCommandAnswer(event.result.content)
    : null;
  const finished = answer?.kind === "finished" ? answer : null;
  const still = answer?.kind === "still-running" ? answer : null;
  const refused = answer?.kind === "refused" ? answer : null;
  const command = finished?.command ?? input.command ?? "check";
  const duration = callDuration(event);
  const note =
    runToolNote(still, input.runId) ??
    (duration !== null ? `· ${duration}` : undefined);
  const failed = refused !== null || (finished !== null && runFailed(finished));
  return (
    <ToolCallCard
      event={event}
      leading={
        finished !== null ? (
          <RunStatusPill run={finished} />
        ) : refused !== null ? (
          <OutcomePill tone="failed">Refused</OutcomePill>
        ) : undefined
      }
      summary={command}
      note={note}
      isError={failed || undefined}
      defaultOpen={refused !== null}
    >
      {finished !== null && <FinishedRunBody run={finished} />}
      {still !== null && <RunStillRunningPart answer={still} />}
      {refused !== null && (
        <Text
          as="p"
          variant="caption"
          className="text-destructive whitespace-pre-wrap"
        >
          {refused.message}
        </Text>
      )}
      {answer?.kind === "text" && (
        <Text as="p" variant="caption" className="whitespace-pre-wrap">
          {answer.text}
        </Text>
      )}
    </ToolCallCard>
  );
}

import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { readCloseTaskAnswer } from "@plugins/tasks/core";
import { Refusal, TaskChip } from "./target-chip";

/** `close_task`'s input, as its card draws it. */
export const CloseTaskInputSchema = z.looseObject({ task_id: z.string() });
type CloseTaskInput = z.infer<typeof CloseTaskInputSchema>;

export function CloseTaskView({ event, input }: ToolViewProps<CloseTaskInput>) {
  const answer = event.result
    ? readCloseTaskAnswer(event.result.content)
    : null;
  const refused = answer?.kind === "refused";
  const note =
    answer?.kind === "closing"
      ? "· closed"
      : answer?.kind === "nothing-to-close"
        ? "· nothing to close"
        : refused
          ? "· refused"
          : undefined;
  return (
    <ToolCallCard
      event={event}
      aside={<TaskChip taskId={input.task_id.trim()} />}
      note={note}
      isError={refused || undefined}
      defaultOpen={refused}
    >
      {refused && <Refusal message={answer.message} />}
      {answer?.kind === "text" && (
        <Text as="p" variant="caption" tone="muted">
          {answer.text}
        </Text>
      )}
    </ToolCallCard>
  );
}

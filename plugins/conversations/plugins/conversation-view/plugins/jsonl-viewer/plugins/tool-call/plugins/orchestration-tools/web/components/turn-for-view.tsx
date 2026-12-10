import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { readTurnForAnswer } from "@plugins/tasks/plugins/outcome-report/plugins/capability/core";
import { Refusal } from "./target-chip";

/** `turn_for`'s input, as its card draws it. */
export const TurnForInputSchema = z.looseObject({
  to: z.string(),
  awaiting: z.string().optional(),
});
type TurnForInput = z.infer<typeof TurnForInputSchema>;

/**
 * One line: whom the agent said its turn is for — handed back to whoever
 * started it, or held on the user with the reply it waits for. Nothing
 * recorded (`user` without `awaiting`) turns the card to its error tone.
 */
export function TurnForView({ event, input }: ToolViewProps<TurnForInput>) {
  const answer = event.result ? readTurnForAnswer(event.result.content) : null;
  const notRecorded = answer?.kind === "not-recorded";
  const to = answer?.kind === "noted" ? answer.to : input.to;
  const summary =
    to === "supervisor"
      ? "Handed back to the supervisor"
      : input.awaiting !== undefined && input.awaiting.trim() !== ""
        ? `Waiting on the user: ${input.awaiting.trim()}`
        : "Waiting on the user";
  return (
    <ToolCallCard
      event={event}
      summary={summary}
      note={notRecorded ? "· not recorded" : undefined}
      isError={notRecorded || undefined}
      defaultOpen={notRecorded}
    >
      {notRecorded && (
        <Refusal message="`user` needs `awaiting`: the reply or decision the agent waits for. Any earlier choice this turn still stands." />
      )}
      {to === "user" && input.awaiting !== undefined && !notRecorded && (
        <Text as="p" variant="caption" className="whitespace-pre-wrap">
          {input.awaiting}
        </Text>
      )}
      {answer?.kind === "text" && (
        <Text as="p" variant="caption" tone="muted">
          {answer.text}
        </Text>
      )}
    </ToolCallCard>
  );
}

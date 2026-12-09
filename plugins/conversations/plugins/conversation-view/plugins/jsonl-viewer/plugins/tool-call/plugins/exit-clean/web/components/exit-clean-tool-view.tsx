import { z } from "zod";
import type {
  ToolCall,
  ToolViewProps,
} from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { readExitCleanResult } from "@plugins/conversations/plugins/conversation-view/plugins/push-and-exit/plugins/exit-precondition/core";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";

/** `exit_clean` takes no input: the card reads none. */
export const ExitCleanInputSchema = z.unknown();

/**
 * What the row says, from the call's result — never from the call alone: an
 * accepted close is one quiet line; a refusal (the conversation stayed open)
 * or a failure opens with what the tool answered.
 */
type ExitCleanRow =
  | { kind: "pending" }
  | { kind: "closing" }
  | { kind: "refused"; refusals: string[] }
  | { kind: "failed"; text: string }
  | { kind: "interrupted"; text: string }
  | { kind: "unread"; text: string };

function exitCleanRow(event: ToolCall): ExitCleanRow {
  const result = event.result;
  if (!result) return { kind: "pending" };
  // The session ended mid-call: whether the close took is not known.
  if (result.outcomeUnknown)
    return { kind: "interrupted", text: result.content };
  if (result.isError) return { kind: "failed", text: result.content };
  const outcome = readExitCleanResult(result.content);
  switch (outcome.outcome) {
    case "closing":
      return { kind: "closing" };
    case "refused":
      return { kind: "refused", refusals: outcome.refusals };
    case "unknown":
      return { kind: "unread", text: result.content };
  }
}

const HEAD: Record<ExitCleanRow["kind"], { summary: string; note?: string }> = {
  pending: { summary: "Closing the conversation" },
  closing: { summary: "Closing the conversation", note: "· all smooth" },
  refused: { summary: "Close refused", note: "· the conversation stays open" },
  failed: { summary: "Close failed" },
  interrupted: { summary: "Asked to close the conversation" },
  unread: { summary: "Asked to close the conversation" },
};

export function ExitCleanToolView({ event }: ToolViewProps<unknown>) {
  const row = exitCleanRow(event);
  const { summary, note } = HEAD[row.kind];
  const body =
    row.kind === "refused"
      ? row.refusals.join("\n\n")
      : row.kind === "failed" ||
          row.kind === "interrupted" ||
          row.kind === "unread"
        ? row.text
        : null;
  return (
    <ToolCallCard
      event={event}
      summary={summary}
      note={note}
      defaultOpen={body !== null}
    >
      {body !== null && (
        <Text
          as="p"
          variant="caption"
          className={
            row.kind === "failed"
              ? "text-destructive whitespace-pre-wrap"
              : "whitespace-pre-wrap"
          }
        >
          {body}
        </Text>
      )}
    </ToolCallCard>
  );
}

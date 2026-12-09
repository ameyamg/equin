import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { FilePath } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/file-path/web";
import { readTranscriptPathsAnswer } from "@plugins/conversations/plugins/transcript-api/core";
import { IdChip } from "@plugins/active-data/plugins/id-chip/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";

/** `transcript_paths`' input, as its card draws it. */
export const TranscriptPathsInputSchema = z.looseObject({
  conversation: z.string(),
});
type TranscriptPathsInput = z.infer<typeof TranscriptPathsInputSchema>;

export function TranscriptPathsView({
  event,
  input,
}: ToolViewProps<TranscriptPathsInput>) {
  const result = event.result;
  const failed = result?.isError === true;
  const answer =
    result && !failed ? readTranscriptPathsAnswer(result.content) : undefined;
  const paths = answer?.kind === "paths" ? answer.paths : [];
  const note =
    answer?.kind === "no-conversation"
      ? "· no such conversation"
      : answer?.kind === "no-transcript"
        ? "· no transcript yet"
        : paths.length > 1
          ? `· + ${paths.length - 1} more`
          : undefined;
  const latest = paths.at(-1);
  return (
    <ToolCallCard
      event={event}
      leading={<IdChip id={input.conversation.trim()} />}
      aside={latest !== undefined && <FilePath filePath={latest} />}
      note={note}
      defaultOpen={failed}
    >
      {failed && (
        <Text
          as="p"
          variant="caption"
          className="text-destructive whitespace-pre-wrap"
        >
          {result.content}
        </Text>
      )}
      {answer?.kind === "text" && (
        <Text
          as="p"
          variant="caption"
          tone="muted"
          className="whitespace-pre-wrap"
        >
          {answer.text}
        </Text>
      )}
      {paths.length > 1 && (
        <Stack gap="xs">
          {paths.map((p) => (
            <FilePath key={p} filePath={p} />
          ))}
        </Stack>
      )}
    </ToolCallCard>
  );
}

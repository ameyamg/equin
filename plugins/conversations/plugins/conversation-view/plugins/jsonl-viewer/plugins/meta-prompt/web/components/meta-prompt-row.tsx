import {
  QUESTION_WITHDRAWN_SOURCE,
  type JsonlEvent,
} from "@plugins/conversations/plugins/transcript-source/core";
import { CollapsibleCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/collapsible-card/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";

const replayIcon = symbol("replay");
const withdrawnIcon = symbol("help");

type MetaPromptEvent = Extract<JsonlEvent, { kind: "meta-prompt" }>;

export function MetaPromptRow({ event }: { event: JsonlEvent }) {
  const e = event as MetaPromptEvent;
  // The note the app appended to a turn that withdrew the agent's open
  // question: named for what happened, not as a resume.
  const withdrawn = e.source === QUESTION_WITHDRAWN_SOURCE;

  // Sibling of the preprompt "Instructions" card on the canonical CollapsibleCard
  // chrome. Neutral (no color accent) with only a dashed border, preserving the
  // "harness, not human" cue while keeping primary as the single Instructions callout.
  return (
    <CollapsibleCard
      className="border-dashed"
      icon={
        <Icon
          icon={withdrawn ? withdrawnIcon : replayIcon}
          className="size-3.5"
        />
      }
      label={withdrawn ? "Question withdrawn" : "Resumed by harness"}
      note={!withdrawn && e.source ? `· ${e.source}` : undefined}
    >
      <Text
        as="div"
        variant="caption"
        className="whitespace-pre-wrap break-words text-muted-foreground"
      >
        {e.text}
      </Text>
    </CollapsibleCard>
  );
}

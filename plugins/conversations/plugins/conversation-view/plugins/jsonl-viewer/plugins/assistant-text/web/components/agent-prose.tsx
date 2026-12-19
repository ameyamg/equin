import { useHomeDisplay } from "@plugins/infra/plugins/host-account/web";
import type { ReactNode } from "react";
import { ActiveDataMarkdown } from "@plugins/active-data/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { useSteadyReveal } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/steady-reveal/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { insertCutMark } from "../internal/cut-mark";
import { useReadAloudMark } from "../internal/read-aloud";
import { useReadAloudPaint } from "../internal/use-read-aloud-paint";
import { useReadAloudSeek } from "../internal/use-read-aloud-seek";

const unreadIcon = symbol("volume-off");

export interface AgentProseProps {
  /** The agent's words: the whole text, or — `streaming` — what has been written so far. */
  text: string;
  /** The conversation that wrote them — with `messageId`, the identity of their active-data blocks. */
  conversationId: string;
  /** The API message id that carries them; null when unknown. */
  messageId: string | null;
  /**
   * The agent is still writing the text (a stand-in for its block): it is
   * revealed at a steady pace, its newest words fading in, rather than in the
   * bursts it arrives in.
   */
  streaming: boolean;
  /** Drawn first inside the prose, so it wraps around it (a floated action strip). */
  leading?: ReactNode;
}

/**
 * The agent's words, as markdown with active-data — the one look of an
 * assistant reply wherever it is shown (a transcript row, an agent thread's
 * answer), still being written or finished — so the finished text replacing
 * the streaming one changes nothing but how much of it shows.
 */
export function AgentProse(props: AgentProseProps) {
  return props.streaming ? <StreamingProse {...props} /> : <Prose {...props} />;
}

function Prose({
  text,
  conversationId,
  messageId,
  streaming,
  leading,
}: AgentProseProps) {
  const homeDisplay = useHomeDisplay();
  // A voice reading this reply aloud (voice mode): the words it has not said
  // yet are painted faint, or a note says its rest will not be said.
  const mark = useReadAloudMark(conversationId, messageId, text);
  const paint = useReadAloudPaint(mark, text);
  // While it is read: a click in it moves the voice there.
  const seek = useReadAloudSeek(mark, paint.ref);
  // Cut in on: "heard to here" where the voice was, in the text drawn.
  const shown = mark?.state === "cut" ? insertCutMark(text, mark.heard) : text;
  return (
    <Stack gap="xs" {...paint} {...seek}>
      <Text as="div" variant="body">
        {leading}
        <ActiveDataMarkdown
          text={homeDisplay(shown)}
          conversationId={conversationId}
          messageId={messageId}
          // Still written: redrawn every frame of the reveal, so only the
          // blocks still open to what comes next are parsed again.
          growing={streaming}
        />
      </Text>
      {mark?.state === "unread" && (
        <Stack direction="row" gap="xs" align="center" className="text-warning">
          <Icon icon={unreadIcon} />
          <Text variant="caption">Not read aloud</Text>
        </Stack>
      )}
    </Stack>
  );
}

function StreamingProse(props: AgentProseProps) {
  const { shown, host } = useSteadyReveal(props.text);
  return (
    <div {...host}>
      <Prose {...props} text={props.text.slice(0, shown)} />
    </div>
  );
}

import { useMemo } from "react";
import { conversationPane } from "@plugins/conversations/plugins/conversation-view/web";
import { rowAction } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/row-actions/web";
import type { JsonlEvent } from "@plugins/conversations/plugins/transcript-source/core";
import { speakableSentences } from "@plugins/media/plugins/speech/core";
import type { SpeechSetup } from "@plugins/media/plugins/speech/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { useReadAloudPlayer } from "../internal/read-aloud-store";

const readIcon = symbol("volume-up");
const stopIcon = symbol("stop");

/**
 * Read aloud, on an agent message with words a voice can say: reads it from
 * its start in the conversation's voice — with voice mode on or off; off, no
 * microphone is opened. While it reads, the same action stops it (and a click
 * in the message moves the voice there). Before the voice is set up, the
 * press sets it up and the message is read once it is.
 */
export function ReadAloudAction({ event }: { event: JsonlEvent }) {
  const { convId } = conversationPane.useParams();
  const player = useReadAloudPlayer(convId);
  const text = event.kind === "assistant-text" ? event.text : null;
  const messageId =
    event.kind === "assistant-text" ? (event.messageId ?? null) : null;
  const speakable = useMemo(
    () =>
      text !== null && speakableSentences(text, { closed: true }).length > 0,
    [text],
  );
  if (player === null || text === null || messageId === null || !speakable)
    return rowAction(null);
  if (player.setup.kind === "unavailable") return rowAction(null);
  const playing = player.playing;
  const mine =
    playing?.messageId === messageId && playing.text === text ? playing : null;
  if (mine)
    return rowAction({
      kind: "button",
      icon: stopIcon,
      label: mine.waiting
        ? "Setting up the voice — stop reading aloud"
        : "Stop reading aloud",
      active: true,
      onClick: player.stop,
    });
  return rowAction({
    kind: "button",
    icon: readIcon,
    label: readLabel(player.setup),
    disabled: player.setup.kind === "failed" || player.setup.kind === "loading",
    onClick: () => player.play({ messageId, text }),
  });
}

function readLabel(setup: SpeechSetup): string {
  switch (setup.kind) {
    case "absent":
      return `Read aloud — ${setup.update ? "updates" : "sets up"} the voice (${setup.sizeHint})`;
    case "installing":
      return "Read aloud — the voice is being set up";
    case "failed":
      return `Read aloud — the voice's setup failed: ${setup.message}`;
    case "loading":
    case "ready":
    case "unavailable":
      return "Read aloud";
  }
}

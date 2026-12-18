import { useState } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { AgentProse } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/assistant-text/web";
import { useVoiceMode } from "../../web/internal/use-voice-mode";

/** An agent message already in the transcript, read on demand. */
const MESSAGE_ID = "msg-read-aloud";
const MESSAGE = `I looked at why the build failed this morning. The type check stopped on the new import in the reader, because the barrel did not export it yet.

\`\`\`ts
export { readStep } from "./reader";
\`\`\`

I added the export and ran the checks again. Everything passed on the second run, including the end to end test of the voice surface. The push is ready whenever you want it. Should I land it now, or wait until the other change is reviewed?`;

/**
 * Read aloud on demand, voice mode off (no microphone): Read aloud reads the
 * message from its start in this machine's voice; a click on a sentence while
 * it plays moves the voice there. The e2e `voice-mode/e2e/read-aloud.ts`
 * drives it on the real speech host (nothing is played on a speaker: the
 * harness's Chromium has no audio output).
 */
export default function ReadAloudExhibit() {
  const [, setNever] = useState(0);
  const mode = useVoiceMode({
    conversationId: "exhibit-read-aloud",
    on: false,
    feed: { kind: "ready", value: null },
    questions: [],
    onTurn: () => setNever((n) => n + 1),
  });
  const now =
    mode.session.kind === "ready" || mode.session.kind === "ending"
      ? mode.session.now
      : null;
  return (
    <Part.Panel>
      <Stack gap="md">
        <Stack direction="row" gap="sm">
          {mode.playing === null ? (
            <Button
              onClick={() =>
                mode.play({ messageId: MESSAGE_ID, text: MESSAGE })
              }
            >
              Read aloud
            </Button>
          ) : (
            <Button variant="outline" onClick={mode.stopPlaying}>
              Stop reading
            </Button>
          )}
        </Stack>
        <Text variant="caption" tone="muted" data-read-aloud-state="">
          Session: {mode.session.kind} · voice setup: {mode.setups.voice.kind} ·
          playing: {mode.playing?.messageId ?? "nothing"}
        </Text>
        <Text variant="caption" tone="muted" data-read-aloud-now="">
          Now: {now?.text ?? "—"}
        </Text>
        <div data-exhibit-transcript="">
          <AgentProse
            text={MESSAGE}
            conversationId="exhibit-read-aloud"
            messageId={MESSAGE_ID}
            streaming={false}
          />
        </div>
      </Stack>
    </Part.Panel>
  );
}

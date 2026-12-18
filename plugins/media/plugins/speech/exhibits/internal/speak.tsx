import { useRef, useState } from "react";
import {
  Button,
  Textarea,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import { PHONON_EN_DEFAULT_VOICE, speakableSentences } from "../../core";
import { usePreferredPace, useSpeakSession, useSpeechSetup } from "../../web";

const SAMPLE = `Sure, I'm looking at the build now. It failed on the type check.

## What I found

The relay closes the socket early... so the page **reconnects** and loses the session. There is one fix - keep the socket open.

\`\`\`ts
const never = "said";
\`\`\`

Should I <go>implement it</go>?`;

/** Characters revealed per step when simulating a streamed reply. */
const STREAM_STEP = 12;
const STREAM_EVERY_MS = 60;

/**
 * Says a markdown text in the default English voice, as a reply would be:
 * cut into sentences by `speakableSentences`, all at once or streamed a few
 * characters at a time. Shows the sentence playing and how far, what waits,
 * a stall, and how long the first sentence took to be heard.
 */
export default function SpeakExhibit() {
  const voice = PHONON_EN_DEFAULT_VOICE;
  const { setup } = useSpeechSetup(voice.engine);
  const [text, setText] = useState(SAMPLE);
  const [firstAudioMs, setFirstAudioMs] = useState<number | null>(null);
  const [lastStop, setLastStop] = useState<string | null>(null);
  const pressedAt = useRef<number | null>(null);
  const streamTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const preferredPace = usePreferredPace();
  const session = useSpeakSession({
    voice: voice.id,
    pace: preferredPace.kind === "ready" ? preferredPace.pace : 1,
    onStarted(_sentence, inMs) {
      const at = pressedAt.current;
      if (at === null) return;
      pressedAt.current = null;
      setFirstAudioMs(Math.round(performance.now() + inMs - at));
    },
  });
  const { state } = session;

  function begin(): void {
    session.start();
    pressedAt.current = performance.now();
    setFirstAudioMs(null);
    setLastStop(null);
  }

  function speakAll(): void {
    begin();
    for (const s of speakableSentences(text, { closed: true })) session.say(s);
  }

  function speakStreamed(): void {
    begin();
    let shown = 0;
    let said = 0;
    streamTimer.current = setInterval(() => {
      shown = Math.min(text.length, shown + STREAM_STEP);
      const closed = shown === text.length;
      const sentences = speakableSentences(text.slice(0, shown), { closed });
      for (const s of sentences.slice(said)) session.say(s);
      said = sentences.length;
      if (closed && streamTimer.current !== null) {
        clearInterval(streamTimer.current);
        streamTimer.current = null;
      }
    }, STREAM_EVERY_MS);
  }

  function stop(): void {
    if (streamTimer.current !== null) clearInterval(streamTimer.current);
    streamTimer.current = null;
    const stopped = session.stop();
    setLastStop(
      stopped.cut
        ? `Cut "${stopped.cut.text}" after ${Math.round(stopped.cut.playedMs)} ms; dropped ${stopped.dropped.length}.`
        : `Nothing playing; dropped ${stopped.dropped.length}.`,
    );
  }

  const open =
    state.kind === "starting" ||
    state.kind === "warming" ||
    state.kind === "ready";

  return (
    <Part.Panel skin="card">
      <Stack direction="col" gap="md">
        <Text variant="label">
          {voice.label} — setup: {setup.kind}
        </Text>
        <Textarea
          rows={8}
          keep={transient("an exhibit's sample text: nothing to keep")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Stack direction="row" gap="sm">
          <Button onClick={speakAll} disabled={open || setup.kind !== "ready"}>
            Speak
          </Button>
          <Button
            variant="outline"
            onClick={speakStreamed}
            disabled={open || setup.kind !== "ready"}
          >
            Speak as streamed
          </Button>
          <Button variant="outline" onClick={stop} disabled={!open}>
            Stop
          </Button>
          <Button
            variant="outline"
            onClick={session.end}
            disabled={state.kind !== "ready"}
          >
            End
          </Button>
        </Stack>
        <Text variant="body" data-speak-state={state.kind}>
          {state.kind === "ready" || state.kind === "ending"
            ? state.stalled
              ? "Voice stalled"
              : state.now
                ? `Saying (${Math.round(state.now.playedMs)}${state.now.durationMs === null ? "" : ` / ${Math.round(state.now.durationMs)}`} ms): ${state.now.text}`
                : "Waiting"
            : state.kind === "error"
              ? `Error (${state.error}): ${state.message}`
              : state.kind}
        </Text>
        {(state.kind === "ready" || state.kind === "ending") &&
          state.waiting.length > 0 && (
            <Text variant="caption" tone="subtle">
              Next: {state.waiting.map((s) => s.text).join(" · ")}
            </Text>
          )}
        {firstAudioMs !== null && (
          <Text variant="caption" data-first-audio-ms={firstAudioMs}>
            First sentence heard {firstAudioMs} ms after the press (voice load
            included on a cold host).
          </Text>
        )}
        {lastStop !== null && <Text variant="caption">{lastStop}</Text>}
      </Stack>
    </Part.Panel>
  );
}

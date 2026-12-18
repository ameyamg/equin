import { useState } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { useVoiceListening } from "../../web/internal/use-voice-listening";

interface EarTurn {
  text: string;
  sentAt: number;
  voiceEndedAt: number;
}

/**
 * Voice mode's ear alone: the microphone and the end-of-turn decision, no
 * voice and no agent. Each turn it would send is listed with when it was
 * sent and when the voice was last heard under it (page `performance.now()`
 * ms), and every phase the turn went through, timed — for
 * `e2e/turn-end-wav.ts`, which plays a recorded WAV as the microphone.
 */
export default function VoiceEar() {
  const [on, setOn] = useState(false);
  const [turns, setTurns] = useState<readonly EarTurn[]>([]);
  const [phases, setPhases] = useState<readonly string[]>([]);
  const [lastPhase, setLastPhase] = useState<string | null>(null);
  const ear = useVoiceListening({
    on,
    voicing: false,
    audible: false,
    spoken: () => [],
    onTurn: (turn) =>
      setTurns((all) => [
        ...all,
        {
          text: turn.text,
          sentAt: performance.now(),
          voiceEndedAt: turn.voiceEndedAt,
        },
      ]),
    onDropped: () => undefined,
    onCut: () => undefined,
    onDuck: () => undefined,
  });
  if (lastPhase !== ear.phase) {
    setLastPhase(ear.phase);
    setPhases((all) => [
      ...all,
      `${ear.phase}@${Math.round(performance.now())}`,
    ]);
  }
  return (
    <Part.Panel>
      <Stack gap="md">
        <Button
          onClick={() => {
            setOn(true);
            ear.begin();
          }}
          disabled={on}
        >
          Turn on
        </Button>
        <Text variant="caption" tone="muted">
          Ear: {ear.session.kind} · setup: {ear.setup.kind} · turn: {ear.phase}
        </Text>
        <Text variant="caption" tone="muted" data-ear-heard="">
          {ear.heard}
        </Text>
        <Text variant="caption" tone="muted" data-ear-phases="">
          {phases.join(" ")}
        </Text>
        {turns.map((t, i) => (
          <Text
            key={i}
            as="pre"
            variant="code"
            data-ear-turn=""
            data-sent-at={Math.round(t.sentAt)}
            data-voice-ended-at={Math.round(t.voiceEndedAt)}
          >
            {t.text}
          </Text>
        ))}
      </Stack>
    </Part.Panel>
  );
}

import { useRef, useState } from "react";
import type { PartialMessage } from "@plugins/conversations/core";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { renderPrompt } from "@plugins/packages/plugins/prompt-template/core";
import { formatSpokenTurn, VOICE_NOTE_TEMPLATE } from "../../core";
import {
  useVoiceMode,
  type OpenQuestion,
  type VoiceFeed,
} from "../../web/internal/use-voice-mode";
import { VoiceSurface, voiceLine } from "../../web/components/voice-surface";

/** The reply on screen when voice mode turns on: never said. */
const HELD: PartialMessage = {
  messageId: "msg-held",
  blocks: [
    {
      kind: "text",
      index: 0,
      text: "This reply was already on screen.",
      closed: true,
    },
  ],
};

const FIRST = `Sure, I looked at the build. It failed on the type check.

\`\`\`ts
const never = "said";
\`\`\``;
const SECOND = `| a | b |
|---|---|
| 1 | 2 |

The fix is one line. Should I <go>push it</go>?`;

/** The question the agent asks (Ask a question). */
const QUESTION: OpenQuestion = {
  toolUseId: "toolu_question",
  questions: [
    {
      question: "Should I push it now?",
      options: [{ label: "Push now" }, { label: "Wait" }],
      multiSelect: false,
    },
  ],
};

const STEP = 9;
const EVERY_MS = 50;

/**
 * Voice mode over a scripted reply: Turn on (the press opens the voice),
 * then Stream a reply — text, a tool call, more text with a table — a few
 * characters at a time, as the partial-message value would carry it.
 */
export default function ScriptedVoiceMode() {
  const [on, setOn] = useState(false);
  const [value, setValue] = useState<PartialMessage | null>(HELD);
  const [streaming, setStreaming] = useState(false);
  const [sent, setSent] = useState<readonly string[]>([]);
  const [questions, setQuestions] = useState<readonly OpenQuestion[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const feed: VoiceFeed = { kind: "ready", value };
  // A spoken turn is "sent" here (no agent): recorded with its note, as the
  // takeover sends it, and the scripted reply streams in answer.
  const mode = useVoiceMode({
    conversationId: "exhibit",
    on,
    feed,
    questions,
    onTurn(turn, voice) {
      const note = renderPrompt(VOICE_NOTE_TEMPLATE, {
        language: "English",
        voiceGender: voice.gender,
      });
      if (!note.ok) throw new Error("the default voice note does not render");
      setSent((all) => [
        ...all,
        formatSpokenTurn(turn.text, {
          text: note.text,
          language: voice.language,
        }),
      ]);
      stream();
    },
  });

  function turnOn(): void {
    setOn(true);
    mode.begin();
  }

  function stream(): void {
    if (timer.current !== null) return;
    const whole = FIRST.length + SECOND.length;
    let shown = 0;
    setStreaming(true);
    timer.current = setInterval(() => {
      shown = Math.min(whole, shown + STEP);
      const first = FIRST.slice(0, shown);
      const second = SECOND.slice(0, Math.max(0, shown - FIRST.length));
      const blocks: PartialMessage["blocks"] = [
        {
          kind: "text",
          index: 0,
          text: first,
          ...closedIf(shown >= FIRST.length),
        },
      ];
      if (shown >= FIRST.length)
        blocks.push({
          kind: "tool_use",
          index: 1,
          toolUseId: "toolu_exhibit",
          name: "Bash",
          inputJson: "{}",
          closed: true,
        });
      if (second.length > 0)
        blocks.push({
          kind: "text",
          index: 2,
          text: second,
          ...closedIf(shown === whole),
        });
      setValue({ messageId: "msg-streamed", blocks });
      if (shown === whole && timer.current !== null) {
        clearInterval(timer.current);
        timer.current = null;
        setStreaming(false);
      }
    }, EVERY_MS);
  }

  const line = voiceLine(mode, {
    working: streaming,
    activity: null,
    blocked: null,
    feedError: null,
  });
  return (
    <Part.Panel>
      <Stack gap="md">
        <Stack direction="row" gap="sm">
          <Button onClick={turnOn} disabled={on}>
            Turn on
          </Button>
          <Button variant="outline" onClick={stream} disabled={!on}>
            Stream a reply
          </Button>
          <Button
            variant="outline"
            onClick={() => setQuestions([QUESTION])}
            disabled={!on}
          >
            Ask a question
          </Button>
        </Stack>
        <Text variant="caption" tone="muted">
          Session: {mode.session.kind} · ear: {mode.listening.session.kind} ·
          turn: {mode.listening.phase} · setup: {mode.setup.kind}
        </Text>
        {sent.map((text, i) => (
          <Text key={i} as="pre" variant="code" data-sent-turn="">
            {text}
          </Text>
        ))}
        {on ? (
          <VoiceSurface
            mode={mode}
            line={line}
            onKeyboard={() => undefined}
            onEnd={() => setOn(false)}
          />
        ) : null}
      </Stack>
    </Part.Panel>
  );
}

/** A block's `closed` as the partial message carries it: present only once closed. */
function closedIf(closed: boolean): { closed?: true } {
  return closed ? { closed: true } : {};
}

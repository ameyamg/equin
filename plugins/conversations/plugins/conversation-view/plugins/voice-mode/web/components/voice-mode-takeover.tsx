import { useEffect, useMemo, useRef } from "react";
import { useConfigResult } from "@plugins/config_v2/web";
import { useSendConversationTurn } from "@plugins/conversations/plugins/conversation-view/plugins/pending-turn/web";
import { pendingQuestions } from "@plugins/conversations/plugins/question-relay/core";
import type { SpeechVoice } from "@plugins/media/plugins/speech/core";
import { renderPrompt } from "@plugins/packages/plugins/prompt-template/core";
import { writtenPrompt } from "@plugins/primitives/plugins/text-editor/core";
import {
  conversationPartialMessage,
  isTurnRunning,
  type PartialMessage,
} from "@plugins/conversations/core";
import { runtimeStreamsReplies } from "@plugins/conversations/plugins/runtime-catalog/core";
import { useLiveConversation } from "@plugins/conversations/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import type { Conversation as ConversationRecord } from "@plugins/tasks/plugins/tasks-core/core";
import { formatSpokenTurn, voiceModeConfig } from "../../core";
import {
  useVoiceMode,
  type OpenQuestion,
  type VoiceFeed,
} from "../internal/use-voice-mode";
import { useVoiceEffort } from "../internal/use-voice-effort";
import type { HeardTurn } from "../internal/use-voice-listening";
import {
  registerVoiceBegin,
  showPromptInVoiceMode,
  turnOffVoiceMode,
  useVoiceModeOn,
} from "../internal/voice-mode-store";
import { VoiceSurface, voiceLine, type VoiceBlocked } from "./voice-surface";

/**
 * Voice mode for the conversation of this pane (`Conversation.PromptTakeover`):
 * always mounted under the prompt, so the voice keeps reading replies while
 * the prompt shows (the keyboard); draws the voice surface while it holds
 * the prompt's place. Leaving the conversation turns voice mode off.
 */
export function VoiceModeTakeover({
  conversation,
  holds,
}: {
  conversation: ConversationRecord;
  holds: boolean;
}) {
  const id = conversation.id;
  const on = useVoiceModeOn(id);
  const live = useLiveConversation(conversation);
  const partial = useLive(
    conversationPartialMessage,
    // Read only while on: every open conversation mounts this.
    on ? { id } : null,
  );
  const feed = foldResource(partial, {
    loading: (): VoiceFeed => ({ kind: "loading" }),
    error: (error, stale): VoiceFeed =>
      stale !== undefined
        ? { kind: "ready", value: stale }
        : {
            kind: "error",
            message: error instanceof Error ? error.message : String(error),
          },
    ready: (value): VoiceFeed => ({ kind: "ready", value }),
    unavailable: (): VoiceFeed => ({ kind: "unavailable" }),
  });
  // The questions the agent holds open (the same read as the question card's).
  const held = useLive(pendingQuestions, { where: { conversationId: id } });
  const questions = useMemo(
    (): readonly OpenQuestion[] | null =>
      foldResource(held, {
        loading: () => null,
        // The question card beside it says why it failed.
        error: () => null,
        ready: (rows) =>
          rows.map((q) => ({ toolUseId: q.toolUseId, questions: q.questions })),
      }),
    [held],
  );

  // Each spoken turn carries the note (Settings → Config → Voice mode),
  // filled for the voice that will answer.
  const config = useConfigResult(voiceModeConfig);
  const template = foldResource(config, {
    loading: () => null,
    error: () => null,
    ready: (c) => c.instructions,
  });
  const sendConversationTurn = useSendConversationTurn();
  // A turn heard before the settings are read waits for them, never goes
  // out without its note.
  const waitingRef = useRef<{ turn: HeardTurn; voice: SpeechVoice } | null>(
    null,
  );
  const send = (turn: HeardTurn, voice: SpeechVoice): void => {
    if (template === null) {
      waitingRef.current = { turn, voice };
      return;
    }
    const note = renderPrompt(template, {
      language: LANGUAGE_NAMES.of(voice.language) ?? voice.language,
      voiceGender: voice.gender,
    });
    if (!note.ok)
      throw new Error(
        `Voice mode's instructions name unknown variables: ${note.unknown.join(", ")}`,
      );
    sendConversationTurn(id, {
      text: writtenPrompt(
        formatSpokenTurn(turn.text, {
          text: note.text,
          language: voice.language,
        }),
      ),
    });
  };
  const sendRef = useLatestRef(send);
  useEffect(() => {
    const waiting = waitingRef.current;
    if (template === null || waiting === null) return;
    waitingRef.current = null;
    sendRef.current(waiting.turn, waiting.voice);
  }, [template, sendRef]);

  const mode = useVoiceMode({
    conversationId: id,
    on,
    feed,
    questions,
    onTurn: (turn, voice) => sendRef.current(turn, voice),
  });
  useVoiceEffort(id, on);

  const beginRef = useLatestRef(mode.begin);
  useEffect(
    () => registerVoiceBegin(id, () => beginRef.current()),
    [id, beginRef],
  );
  useEffect(() => () => turnOffVoiceMode(id), [id]);

  if (!on || !holds) return null;
  const blocked: VoiceBlocked = !runtimeStreamsReplies(conversation.runtime)
    ? "no-stream"
    : feed.kind === "unavailable"
      ? "no-machine"
      : null;
  const line = voiceLine(mode, {
    working: isTurnRunning(live),
    activity: activityOf(feed.kind === "ready" ? feed.value : null),
    blocked,
    feedError:
      feed.kind === "error"
        ? feed.message
        : config.status === "error"
          ? `Voice mode's settings could not be read: ${String(config.error)}`
          : null,
  });
  return (
    <VoiceSurface
      mode={mode}
      line={line}
      onKeyboard={() => showPromptInVoiceMode(id)}
      onEnd={() => turnOffVoiceMode(id)}
    />
  );
}

const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], { type: "language" });

/** What the agent is doing in the message it writes, in a few words. */
function activityOf(value: PartialMessage | null): string | null {
  const last = value?.blocks.at(-1);
  if (!last || last.closed) return null;
  if (last.kind === "tool_use") return `Running ${last.name}`;
  if (last.kind === "thinking") return "Thinking";
  return null;
}

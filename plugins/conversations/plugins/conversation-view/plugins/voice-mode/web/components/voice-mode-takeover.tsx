import { useEffect } from "react";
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
import { useVoiceMode, type VoiceFeed } from "../internal/use-voice-mode";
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
  const mode = useVoiceMode({ conversationId: id, on, feed });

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
    feedError: feed.kind === "error" ? feed.message : null,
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

/** What the agent is doing in the message it writes, in a few words. */
function activityOf(value: PartialMessage | null): string | null {
  const last = value?.blocks.at(-1);
  if (!last || last.closed) return null;
  if (last.kind === "tool_use") return `Running ${last.name}`;
  if (last.kind === "thinking") return "Thinking";
  return null;
}

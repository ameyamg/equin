import { useEffect, useRef } from "react";
import {
  setConversationEffort,
  type LiveEffort,
} from "@plugins/conversations/core";
import type { ConversationStatus } from "@plugins/tasks/plugins/tasks-core/core";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { clientLog } from "@plugins/primitives/plugins/log-channels/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";

/** How much the agent thinks while the user talks: thinking is silence before the first word. */
const VOICE_EFFORT: LiveEffort = "low";

/**
 * While voice mode is on, the conversation's agent thinks little
 * (`VOICE_EFFORT`), set live; turned off (or left), back to the level it was
 * launched with. Each outcome is logged (`voice-mode` channel): an agent that
 * cannot be asked (`unsupported`: started before it could) keeps its level.
 * An agent not running when asked (`not-running`: a conversation started by
 * voice, whose agent is still being made, or one resumed by the turn) is
 * asked again when the conversation's status next changes, until one answers.
 * A failed call toasts.
 */
export function useVoiceEffort(
  conversationId: string,
  on: boolean,
  status: ConversationStatus,
): void {
  const effort = useEndpointMutation(setConversationEffort);
  const effortRef = useLatestRef(effort);
  /** The last answer to `VOICE_EFFORT` while on (null: none yet). */
  const outcomeRef = useRef<string | null>(null);
  const setRef = useLatestRef((level: LiveEffort): void => {
    const mutation = effortRef.current;
    // No computer behind the page: no agent to ask either.
    if (mutation.kind !== "available") return;
    mutation.mutate(
      { params: { id: conversationId }, body: { level } },
      {
        onSuccess: (data) => {
          if (level === VOICE_EFFORT) outcomeRef.current = data.outcome;
          clientLog(
            "voice-mode",
            `${conversationId} thinking ${level}: ${data.outcome}`,
          );
        },
      },
    );
  });
  useEffect(() => {
    if (!on) return;
    outcomeRef.current = null;
    const set = setRef.current;
    set(VOICE_EFFORT);
    return () => set("as-launched");
  }, [conversationId, on, setRef]);
  // The agent was not running when asked: its status moving (starting →
  // working, a resume) may mean it runs now.
  useEffect(() => {
    if (on && outcomeRef.current === "not-running")
      setRef.current(VOICE_EFFORT);
  }, [on, status, setRef]);
}

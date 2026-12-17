import { useEffect } from "react";
import {
  setConversationEffort,
  type LiveEffort,
} from "@plugins/conversations/core";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { clientLog } from "@plugins/primitives/plugins/log-channels/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";

/** How much the agent thinks while the user talks: thinking is silence before the first word. */
const VOICE_EFFORT: LiveEffort = "low";

/**
 * While voice mode is on, the conversation's agent thinks little
 * (`VOICE_EFFORT`), set live; turned off (or left), back to the level it was
 * launched with. Each outcome is logged (`voice-mode` channel): an agent that
 * cannot be asked (`unsupported`: started before it could) keeps its level,
 * one not running starts at its launch level anyway. A failed call toasts.
 */
export function useVoiceEffort(conversationId: string, on: boolean): void {
  const effort = useEndpointMutation(setConversationEffort);
  const effortRef = useLatestRef(effort);
  useEffect(() => {
    if (!on) return;
    const set = (level: LiveEffort): void => {
      const mutation = effortRef.current;
      // No computer behind the page: no agent to ask either.
      if (mutation.kind !== "available") return;
      mutation.mutate(
        { params: { id: conversationId }, body: { level } },
        {
          onSuccess: (data) =>
            clientLog(
              "voice-mode",
              `${conversationId} thinking ${level}: ${data.outcome}`,
            ),
        },
      );
    };
    set(VOICE_EFFORT);
    return () => set("as-launched");
  }, [conversationId, on, effortRef]);
}

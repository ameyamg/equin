import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { Conversation } from "@plugins/conversations/plugins/conversation-view/web";
import { PromptEditorSlots } from "@plugins/primitives/plugins/prompt-editor/web";
import {
  InlineChip,
  inlineChip,
} from "@plugins/primitives/plugins/text-editor/plugins/inline-chip/web";
import { VOICE_MODE_RE, voiceModeConfig } from "../core";
import { SpokenChip } from "./components/spoken-chip";
import { VoiceModeEntry } from "./components/voice-mode-entry";
import { VoiceModeTakeover } from "./components/voice-mode-takeover";
import { VOICE_TAKEOVER } from "./internal/voice-mode-store";

export default {
  description:
    "Voice mode on a conversation: talk with the agent and hear it. A wave button beside the dictation mic turns it on (per conversation, page state only — first use downloads dictation and the voice), and the prompt box becomes the voice surface (the keyboard gives the prompt back while voice mode keeps going). The microphone stays open: what the user says shows live and is sent as their turn once they pause — the engine's draft settled first so the ending is intact, an ending on a filler ('uh', 'and so', 'euh') held as unfinished — carrying a <voice-mode> token (the Voice mode instructions from Settings → Config, filled with the voice's language and gender), drawn as a Spoken chip and dropped when Stop hands the turn back to the draft. The agent's voice never reaches the microphone as a turn (deaf while it plays). The agent thinks at low effort while voice mode is on (set live), back to its launch level after. Each reply the main agent writes from then on is said sentence by sentence as it streams, never the reply already on screen and never twice, and an open question is said with its options; the reply in the transcript is bright up to the word being said; a reply that cannot be said says so. Microphone mute, the voice picker and End on the surface.",
  contributions: [
    PromptEditorSlots.FloatingAction({
      id: "voice-mode",
      requires: [],
      component: VoiceModeEntry,
    }),
    Conversation.PromptTakeover({
      id: VOICE_TAKEOVER,
      requires: [],
      component: VoiceModeTakeover,
    }),
    // A spoken turn's note, in the user's bubble: transcript only — it is
    // addressed to the agent, and rides on that one turn.
    InlineChip.Tag(
      inlineChip({
        id: "voice-mode-spoken",
        pattern: VOICE_MODE_RE,
        surfaces: ["transcript"],
        modelText: "self-describing",
        sentOnly: true,
        // The token's body is a note over several lines.
        spansLines: true,
        component: SpokenChip,
      }),
    ),
    ConfigV2.WebRegister({ descriptor: voiceModeConfig }),
  ],
} satisfies PluginDefinition;

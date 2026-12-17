import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Conversation } from "@plugins/conversations/plugins/conversation-view/web";
import { PromptEditorSlots } from "@plugins/primitives/plugins/prompt-editor/web";
import { VoiceModeEntry } from "./components/voice-mode-entry";
import { VoiceModeTakeover } from "./components/voice-mode-takeover";
import { VOICE_TAKEOVER } from "./internal/voice-mode-store";

export default {
  description:
    "Voice mode on a conversation, output stage: a wave button beside the dictation mic turns it on (per conversation, page state only — first use downloads the voice), and the prompt box becomes the voice surface (the keyboard gives the prompt back while voice mode keeps reading). Each reply the main agent writes from then on is said sentence by sentence as it streams (conversationPartialMessage → speakableSentences → the local speech host), never the reply already on screen and never twice; the reply in the transcript is bright up to the word being said; a reply that cannot be said (a runtime that does not stream, a lost tail) says so. Mute, the voice picker and End on the surface.",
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
  ],
} satisfies PluginDefinition;

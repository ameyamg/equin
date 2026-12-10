import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { PromptEditorSlots } from "@plugins/primitives/plugins/prompt-editor/web";
import { voiceInputConfig } from "../core";
import { VoiceInputButton } from "./components/voice-input-button";

export default {
  description:
    "Voice dictation for the prompt editor: the browser's Web Speech API by default, or on-device dictation through the local speech host (media/speech) when the Voice input engine setting says so — set up from the mic itself, which downloads the model once.",
  contributions: [
    ConfigV2.WebRegister({ descriptor: voiceInputConfig }),
    PromptEditorSlots.FloatingAction({
      id: "voice-input",
      requires: [],
      component: VoiceInputButton,
    }),
  ],
} satisfies PluginDefinition;

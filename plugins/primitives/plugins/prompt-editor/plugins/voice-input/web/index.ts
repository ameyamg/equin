import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { PromptEditorSlots } from "@plugins/primitives/plugins/prompt-editor/web";
import { voiceInputConfig } from "../core";
import { DictationButton } from "./components/dictation-button";

export { DictationButton };

export default {
  description:
    "Voice dictation for the prompt editor: the browser's Web Speech API by default, or on-device dictation through the local speech host (media/speech) when the Voice input engine setting says so — set up from the mic itself, which downloads the model once. The words heard but not settled yet are drawn faintly in the field at the caret (text-editor's useProvisionalText) and become text there. The same mic is exported as DictationButton for any TextEditor bottom bar (the composer draws it beside its send control).",
  contributions: [
    ConfigV2.WebRegister({ descriptor: voiceInputConfig }),
    PromptEditorSlots.FloatingAction({
      id: "voice-input",
      requires: [],
      component: DictationButton,
    }),
  ],
} satisfies PluginDefinition;

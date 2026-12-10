import { defineConfig } from "@plugins/config_v2/core";
import { enumField } from "@plugins/fields/plugins/enum/plugins/config/core";

/** The engines the mic can dictate with — the setting's options and the mic's right-click menu. */
export const VOICE_INPUT_ENGINES = [
  { value: "browser", label: "Browser" },
  { value: "local", label: "On-device (Parakeet)" },
] as const;

/**
 * Which engine the prompt editor's mic dictates with. `browser` (the default)
 * costs nothing to install; `local` is the opt-in to on-device dictation
 * (media/speech): its model is downloaded only when the user then presses
 * Set up on the mic.
 */
export const voiceInputConfig = defineConfig({
  fields: {
    engine: enumField({
      label: "Voice input engine",
      description:
        "Browser: the browser's speech service (in Chrome, audio is sent to Google). On-device: Parakeet TDT v3 runs on this Mac (Apple Silicon) — nothing leaves the machine; the first use downloads about 2.8 GB, after you press Set up on the mic.",
      options: [...VOICE_INPUT_ENGINES],
      default: "browser",
    }),
  },
});

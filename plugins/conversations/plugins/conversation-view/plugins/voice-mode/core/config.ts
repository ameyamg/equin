import { defineConfig } from "@plugins/config_v2/core";
import { promptField } from "@plugins/config_v2/plugins/prompts/core";
import { VOICE_NOTE_TEMPLATE, VOICE_NOTE_VARIABLES } from "./instructions";

/**
 * Voice mode's settings (Settings → Config). `instructions` is the note every
 * spoken turn carries to the agent, filled per turn — edit it here, then port
 * the edit back to {@link VOICE_NOTE_TEMPLATE} to make it the default.
 */
export const voiceModeConfig = defineConfig({
  fields: {
    instructions: promptField({
      label: "Instructions",
      description:
        "Added to every turn you speak in voice mode: tells the agent you are listening, and how to talk. Read at each spoken turn.",
      default: VOICE_NOTE_TEMPLATE,
      rows: 12,
      variables: VOICE_NOTE_VARIABLES,
    }),
  },
});

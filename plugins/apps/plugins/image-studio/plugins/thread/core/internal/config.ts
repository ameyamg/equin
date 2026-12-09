import { defineConfig } from "@plugins/config_v2/core";
import { promptField } from "@plugins/config_v2/plugins/prompts/core";
import { dynamicEnumField } from "@plugins/fields/plugins/dynamic-enum/plugins/config/core";
import {
  STUDIO_THREAD_TEMPLATE,
  STUDIO_THREAD_VARIABLES,
} from "./instructions";

/**
 * Image Studio's thread settings (Settings → Config → Image Studio): the
 * model a Studio thread runs on (Sonnet by default — D7) and its agent's
 * instructions, filled at each launch.
 */
export const imageStudioConfig = defineConfig({
  name: "image-studio",
  fields: {
    model: dynamicEnumField({
      label: "Thread model",
      description:
        "The model the Studio's image threads run on (Iterate, and the canvas's conversation). Sonnet answers fastest.",
      default: "sonnet",
    }),
    instructions: promptField({
      label: "Thread instructions",
      description:
        "The image assistant's whole prompt (its CLAUDE.md), read at each new thread.",
      default: STUDIO_THREAD_TEMPLATE,
      rows: 20,
      variables: STUDIO_THREAD_VARIABLES,
    }),
  },
});

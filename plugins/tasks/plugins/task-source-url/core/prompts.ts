import { defineConfig } from "@plugins/config_v2/core";
import { promptField } from "@plugins/config_v2/plugins/prompts/core";

/** What a task's agents are told about the page the task was filed from and
 * how it was drawn (the `source-page` system-prompt section), edited in
 * Settings → Config. */
export const sourcePagePromptsConfig = defineConfig({
  name: "agent-instructions",
  fields: {
    sourcePage: promptField({
      label: "Source page",
      description:
        "Told to a task's agents about the page the task was filed from.",
      default: "The user was on {{url}} when filing this task.",
      rows: 2,
      variables: [{ name: "url", description: "the page's URL" }],
    }),
    sourceView: promptField({
      label: "Source page view",
      description:
        "Told to a task's agents about how that page was drawn — a real phone, Mobile view on a desktop, a desktop window — when the filer could see it.",
      default: "Filed from {{view}}.",
      rows: 2,
      variables: [
        {
          name: "view",
          description:
            "the device the page was on, e.g. 'a real phone (viewport 390×844)'",
        },
      ],
    }),
  },
});

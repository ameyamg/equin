import { defineConfig } from "@plugins/config_v2/core";
import { promptField } from "@plugins/config_v2/plugins/prompts/core";

/** What a task's agents are told about who asked for the task (the
 * `who-asked` system-prompt section), edited in Settings → Config. */
export const whoAskedPromptsConfig = defineConfig({
  name: "agent-instructions",
  fields: {
    whoAskedUser: promptField({
      label: "Who asked: the user",
      description:
        "Told to the agent of a task an agent filed citing a user request the server found.",
      default:
        "An agent filed this task ({{conversation}}) at the user's request: {{evidence}}",
      rows: 2,
      variables: [
        { name: "conversation", description: "the filing conversation's id" },
        {
          name: "evidence",
          description:
            "where the user asked, with their words (a turn of theirs, or their answer to a decision)",
        },
      ],
    }),
    whoAskedAgent: promptField({
      label: "Who asked: an agent",
      description:
        "Told to the agent of a task an agent filed with no user request recorded.",
      default:
        "An agent filed this task ({{conversation}}) on its own: no user request is recorded for it. If its text says the user asked for it, that is the filing agent's claim, not a checked fact.",
      rows: 3,
      variables: [
        { name: "conversation", description: "the filing conversation's id" },
      ],
    }),
  },
});

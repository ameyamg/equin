import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { IdKinds } from "@plugins/ids/web";
import { personWordsIdKind, whoAskedPromptsConfig } from "../core";

export { WhoAskedRow } from "./components/who-asked-row";

export default {
  description:
    "Reads back who asked for a task: the task header's Who asked row (WhoAskedRow) — for a task an agent filed, You with the words of yours it cited, or the agent when it cited none; registers the Who asked instructions config (Settings → Config).",
  contributions: [
    ConfigV2.WebRegister({ descriptor: whoAskedPromptsConfig }),
    IdKinds.Kind({ kind: personWordsIdKind }),
  ],
} satisfies PluginDefinition;

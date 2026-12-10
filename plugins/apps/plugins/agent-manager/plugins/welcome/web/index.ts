import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { Shell } from "@plugins/shell/web";
import { opensPane } from "@plugins/primitives/plugins/app-shell/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { welcomeColumnPane, welcomePane } from "./panes";

export { welcomeColumnPane, welcomePane } from "./panes";

export default {
  description:
    "Landing pane (agent-manager index) shown at `/agents` — and as a column (`/agents/home/…`) once something on it opens a pane beside it — and the sidebar's New conversation entry, which opens it — its one prompt is where a conversation starts.",
  contributions: [
    Pane.Register({ pane: welcomePane }),
    Pane.Register({ pane: welcomeColumnPane }),
    Shell.Sidebar({
      id: "new-conversation",
      title: "New conversation",
      icon: symbol("add"),
      opens: opensPane(welcomePane, {}),
    }),
  ],
  slots: { welcome: welcomePane },
} satisfies PluginDefinition;

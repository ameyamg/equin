import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Apps } from "@plugins/apps-core/web";
import { jukeboxApp } from "../core";
import { JukeboxLayout } from "./components/jukebox-layout";
import { JukeboxShell } from "./slots";

export { JukeboxShell } from "./slots";

export default {
  description:
    "The Jukebox app's rail entry and frame (the standard app shell around the full-pane renderer), the JukeboxShell.Sidebar slot (the app shell's sidebar: Listen from jukebox/listen, the songs, the saved views and the tag tree from jukebox/library, the Inbox from jukebox/inbox) and the JukeboxShell.BottomBar slot, the app shell's bottom bar across the whole app under the sidebar and the panes, where the player bar sits on every view, and the JukeboxShell.Search slot, the app shell's top strip over the panes, where the library's search sits.",
  contributions: [Apps.App({ app: jukeboxApp, component: JukeboxLayout })],
  slots: { ...JukeboxShell },
} satisfies PluginDefinition;

import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Apps } from "@plugins/apps-core/web";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { opensPane } from "@plugins/primitives/plugins/app-shell/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { jukeboxApp } from "../core";
import { JukeboxLayout } from "./components/jukebox-layout";
import { homePane } from "./components/home-pane";
import { JukeboxShell } from "./slots";

export { JukeboxShell } from "./slots";

export default {
  description:
    "The Jukebox app's rail entry and frame (the standard app shell around the full-pane renderer) its placeholder index pane (the library's songs, inbox, artists and tags, counted live), the JukeboxShell.Sidebar slot (the app shell's sidebar: Listen — the index pane — here, the songs and the tag tree from jukebox/library) and the JukeboxShell.Footer slot under the panes, where the player bar sits on every view.",
  contributions: [
    Apps.App({ app: jukeboxApp, component: JukeboxLayout }),
    Pane.Register({ pane: homePane }),
    JukeboxShell.Sidebar({
      id: "listen",
      title: "Listen",
      icon: symbol("home"),
      opens: opensPane(homePane, {}),
    }),
  ],
  slots: { "jukebox-home": homePane, ...JukeboxShell },
} satisfies PluginDefinition;

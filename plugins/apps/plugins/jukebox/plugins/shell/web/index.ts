import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Apps } from "@plugins/apps-core/web";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { jukeboxApp } from "../core";
import { JukeboxLayout } from "./components/jukebox-layout";
import { homePane } from "./components/home-pane";

export default {
  description:
    "The Jukebox app's rail entry and frame (the standard app shell around the full-pane renderer) and its placeholder index pane: the library's songs, inbox, artists and tags, counted live.",
  contributions: [
    Apps.App({ app: jukeboxApp, component: JukeboxLayout }),
    Pane.Register({ pane: homePane }),
  ],
  slots: { "jukebox-home": homePane },
} satisfies PluginDefinition;

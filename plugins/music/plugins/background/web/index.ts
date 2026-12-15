import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Core } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { ActionBar } from "@plugins/shell/plugins/action-bar/web";
import { backgroundMusicConfig } from "../shared/config";
import { BackgroundMusic } from "./slots";
import { BackgroundMusicRoot } from "./components/background-music-root";
import { MusicButton } from "./components/music-button";
import { musicPlaying } from "./internal/store";

export { BackgroundMusic } from "./slots";
export type {
  BackgroundMusicPlayerProps,
  BackgroundMusicSource,
  BackgroundMusicTrackSkip,
} from "./slots";
export {
  useForegroundMusic,
  useMusicSource,
  type MusicSourceHandle,
} from "./internal/hooks";

export default {
  description:
    "The background music service: apps offer music as BackgroundMusic.Source contributions (an app, a kind, useTitle, and usePlayer — or a Player component, for a player that needs the DOM (an embedded YouTube iframe) — run from the page root, so the music outlives the app's views; a root host of every scope of which one runs, so a page holding the service only for a scope — the website's live demo — plays it too); the service plays one at a time per page and one page at a time in the browser (a BroadcastChannel claim, the playing page's state mirrored to the others' buttons and driven from them, a per-page Web Lock telling when it is gone). An app view reports itself on screen with useMusicSource(id, { shown }): when the last view leaves, its music pauses unless Keep playing across apps (config, on by default) is on — never across a closed desktop window (useSurfaceShowsAppsSideBySide: leaving there is closing the app); music an app plays itself (useForegroundMusic) pauses background music nobody sees. Music an app played in its view can outlive the view (useMusicSource(id).adopt(), a Sonata song whose page went away): kept across apps (and not left by closing its desktop window), it becomes what the service plays; a source carrying only such music lists itself while it has some (useAvailable) and may keep its own volume (ownVolume: no device slider, no gain). The global action bar's music button (a note, moving bars while playing; on a phone its own entry in the ⋯ menu while music plays, in More otherwise) opens the panel: now playing with its app, ⏮ / ⏭ for a source with tracks to skip (useTrackSkip: the Jukebox's queue, Isle's moods — driven in whichever tab plays it), play / pause (Play on music another tab holds paused plays it in this tab, unless only that tab has it), the device's volume and stop; every app's music; and the across-apps switch.",
  contributions: [
    ConfigV2.WebRegister({ descriptor: backgroundMusicConfig }),
    Core.Root({ component: BackgroundMusicRoot, scope: "each" }),
    // On a phone, its own entry in the ⋯ menu while music plays.
    ActionBar.Item({
      id: "music",
      component: MusicButton,
      phone: { promoted: musicPlaying },
    }),
  ],
  slots: BackgroundMusic,
} satisfies PluginDefinition;

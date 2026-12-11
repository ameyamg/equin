import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { BackgroundMusic } from "@plugins/music/plugins/background/web";
import { jukeboxApp } from "@plugins/apps/plugins/jukebox/plugins/shell/core";
import { JukeboxShell } from "@plugins/apps/plugins/jukebox/plugins/shell/web";
import { jukeboxPlayerConfig } from "../shared/config";
import { JukeboxPlayer } from "./components/jukebox-player";
import { PlayerBar } from "./components/player-bar";
import {
  useJukeboxMusicAvailable,
  useJukeboxMusicTitle,
  useJukeboxTrackSkip,
} from "./internal/music";
import { JUKEBOX_MUSIC_SOURCE } from "./internal/source";

export { useJukeboxPlayer, type JukeboxPlayer } from "./internal/public";

export default {
  description:
    "The Jukebox player: one YouTube player for the app — the `jukebox` background music source's Player, rendered at the page root, so playback outlives the app's views and follows Keep playing across apps; its iframe lives on a stage parked off screen and moved (Element.moveBefore, never reloaded) into the video card. A page-global queue (play a list from a song, play next, add to queue, previous / next, jump), kept in this browser as the last queue played (a window around its song) and restored on the next page load, so the music button's panel always offers the Jukebox — and, asked to play with nothing ever queued, the player shuffles the whole library; the player bar under every view (JukeboxShell.Footer: thumbnail, title, artist, ⏮ ▶ ⏭, 'Playing from <scope> · n / N', Queue and Video); the queue panel; the media session with next / previous, and the music button's ⏮ / ⏭ (the source's useTrackSkip); YouTube autoplay — past the queue's end, YouTube's Mix for its last song ('∞ YouTube autoplay · after <song>', its picks marked when in the library, ＋ Save into the inbox, the Autoplay switch, a config on by default); a refused video is reported to the dead-video ledger (library-core) and skipped. useJukeboxPlayer() is what the library starts playback with.",
  contributions: [
    ConfigV2.WebRegister({ descriptor: jukeboxPlayerConfig }),
    BackgroundMusic.Source({
      id: JUKEBOX_MUSIC_SOURCE,
      app: jukeboxApp,
      kind: "Songs",
      useTitle: useJukeboxMusicTitle,
      useAvailable: useJukeboxMusicAvailable,
      useTrackSkip: useJukeboxTrackSkip,
      Player: JukeboxPlayer,
      // The player puts its song in the media session, with next / previous.
      ownsMediaSession: true,
    }),
    JukeboxShell.Footer({ id: "player-bar", component: PlayerBar }),
  ],
} satisfies PluginDefinition;

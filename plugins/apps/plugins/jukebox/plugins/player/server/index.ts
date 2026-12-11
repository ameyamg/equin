import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { jukeboxPlayerOp, jukeboxQueueOp } from "../core";
import { jukeboxPlayerConfig } from "../shared/config";
import {
  handlePlayerOp,
  handleQueueOp,
  jukeboxPagePresenceServed,
  jukeboxPlaybackServed,
} from "./internal/handlers";

export default {
  description:
    "The Jukebox player, server half: the one shared playback every tab and device shows and drives — the jukebox_playback row (the whole queue, and the page making sound as it last reported itself: its device, playing or paused, and where in which entry), served as jukebox.playback (a window of 50 entries before the one playing and 250 from it, the queue's length, the active page); POST /api/jukebox/playback/queue moves the queue with the core's reducer under a row lock (play a list, queue a song, next / previous from the entry still playing — so a second 'ended' or a double click is no step —, jump to an entry by key, a refused entry skipped; the queue running out marks the playing page paused) and POST /api/jukebox/playback/player takes a page's report of itself playing (it becomes the active page), a remote pause / resume, and the active page's release; both answer the write's transaction id to await. jukebox.page-presence ({ pageId }) is held subscribed by the page playing: its subscription ending — the page's socket gone past the live runtime's reconnect linger, never on a reconnect within it — marks that page paused if it still plays, so no page shows 'Playing on' a page that crashed, went offline or slept. Registers the player config (Autoplay — YouTube's Mix after the queue ends) for Settings → Config.",
  httpRoutes: {
    [jukeboxQueueOp.route]: handleQueueOp,
    [jukeboxPlayerOp.route]: handlePlayerOp,
  },
  contributions: [
    ConfigV2.Register({ descriptor: jukeboxPlayerConfig }),
    ...jukeboxPlaybackServed.declare,
    ...jukeboxPagePresenceServed.declare,
  ],
} satisfies ServerPluginDefinition;

import { db } from "@plugins/database/server";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import { serveValue } from "@plugins/network/plugins/live/server";
import {
  jukeboxPagePresence,
  jukeboxPlayback,
  jukeboxPlayerOp,
  jukeboxQueueOp,
} from "../../core";
import {
  holdsPlace,
  loadPlayback,
  writePageGone,
  writePlayerOp,
  writeQueueOp,
} from "./playback";
import { pagePresenceOptions } from "./presence";
import { _jukeboxPlayback } from "./tables";

export const jukeboxPlaybackServed = serveValue(jukeboxPlayback, {
  source: "db",
  reads: {
    tables: [_jukeboxPlayback],
    reason: "the shared playback is the one row of jukebox_playback",
  },
  loader: () => loadPlayback(db),
});

export const handleQueueOp = implement(jukeboxQueueOp, ({ body }) =>
  writeQueueOp(db, body),
);

export const handlePlayerOp = implement(jukeboxPlayerOp, ({ body }) =>
  writePlayerOp(db, body, Date.now()),
);

/** A page's presence ended, now: if it was playing, it now reads paused. */
function pageGone(pageId: string): Promise<unknown> {
  return writePageGone(db, pageId, Date.now());
}

export const jukeboxPagePresenceServed = serveValue(
  jukeboxPagePresence,
  pagePresenceOptions({
    holdsPlace: (pageId) => holdsPlace(db, pageId),
    gone: pageGone,
  }),
);

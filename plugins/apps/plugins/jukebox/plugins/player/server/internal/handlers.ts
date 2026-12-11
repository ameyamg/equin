import { db } from "@plugins/database/server";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import { serveValue } from "@plugins/network/plugins/live/server";
import { jukeboxPlayback, jukeboxPlayerOp, jukeboxQueueOp } from "../../core";
import { loadPlayback, writePlayerOp, writeQueueOp } from "./playback";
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

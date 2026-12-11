import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import {
  PlaybackSchema,
  PlayerOpSchema,
  QueueOpSchema,
  QueueOutcomeSchema,
} from "./schema";

/**
 * The Jukebox's one playback, shared by every tab and device: the queue (a
 * window around the entry playing) and the page making sound. Every page
 * shows it and drives it; one page plays it.
 */
export const jukeboxPlayback = liveValue("jukebox.playback", {
  schema: PlaybackSchema,
});

/**
 * A page's presence, as the server's live connection knows it: the page
 * playing the Jukebox holds `{ pageId }` subscribed. The subscription is what
 * the server watches: it ends when the page unsubscribes, or when its socket
 * closed and the tab did not come back within the live runtime's reconnect
 * linger (`SOCKET_LINGER_MS`) — a reconnect replays it and it never ends. Its
 * end marks the page, if still playing, paused (`applyPageGone`). The value:
 * whether the server counts this page as the active one.
 */
export const jukeboxPagePresence = liveValue("jukebox.page-presence", {
  schema: z.object({ holdsPlace: z.boolean() }),
  params: ["pageId"],
});

/** The write's ack token (`currentTxId`); null when nothing was written. */
const WatermarkSchema = z.string().nullable();

export const JukeboxQueueOpBodySchema = z.object({
  pageId: z.string().min(1),
  autoplay: z.boolean(),
  op: QueueOpSchema,
});
export type JukeboxQueueOpBody = z.infer<typeof JukeboxQueueOpBodySchema>;

export const JukeboxPlayerOpBodySchema = z.object({
  pageId: z.string().min(1),
  op: PlayerOpSchema,
});
export type JukeboxPlayerOpBody = z.infer<typeof JukeboxPlayerOpBodySchema>;

/**
 * Move the shared queue. `pageId` is the page asking (the active page's
 * `changedBy` when the queue runs out); `autoplay` is its Autoplay setting.
 */
export const jukeboxQueueOp = defineEndpoint({
  route: "POST /api/jukebox/playback/queue",
  body: JukeboxQueueOpBodySchema,
  response: z.object({
    outcome: QueueOutcomeSchema,
    watermark: WatermarkSchema,
  }),
});

/** A page reports the playing page (itself), or pauses / resumes it remotely. */
export const jukeboxPlayerOp = defineEndpoint({
  route: "POST /api/jukebox/playback/player",
  body: JukeboxPlayerOpBodySchema,
  response: z.object({ watermark: WatermarkSchema }),
});

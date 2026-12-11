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

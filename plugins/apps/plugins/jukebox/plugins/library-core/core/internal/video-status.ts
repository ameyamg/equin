import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import type { EmbedStatus } from "@plugins/integrations/plugins/youtube/core";

// ── Dead videos ──────────────────────────────────────────────────────────────
//
// A song's YouTube video can be removed, made private or closed to embedding.
// Two sources say so: the player that tried it (its `onError` code) and
// YouTube's oEmbed endpoint, asked when the player refuses. Each keeps its
// own evidence in `jukebox_videos`; the verdict is resolved from both.

/** The statuses a queue never plays and the library dims. */
export const DEAD_VIDEO_STATUSES = [
  "gone",
  "not-embeddable",
] as const satisfies readonly EmbedStatus[];

/** Whether a song's `videoStatus` says its video does not play here. */
export function isDeadVideo(status: string | null | undefined): boolean {
  return status === "gone" || status === "not-embeddable";
}

/**
 * The verdict on a video from each source's decided answer (null: that source
 * has none). oEmbed's `gone` wins outright — a removed video is gone whoever
 * played it before; otherwise the player wins (oEmbed is blind to region
 * blocks and to videos that refuse other sites); otherwise oEmbed's answer.
 */
export function resolveVideoStatus(evidence: {
  player: EmbedStatus | null;
  oembed: EmbedStatus | null;
}): EmbedStatus | null {
  if (evidence.oembed === "gone") return "gone";
  return evidence.player ?? evidence.oembed;
}

/**
 * The player could not play a video: `code` is the IFrame API's `onError`
 * code. Recorded as the player's evidence (100 gone, 101 / 150 not
 * embeddable; any other code says nothing about the video) and checked with
 * oEmbed at once. Answers the resolved verdict.
 */
export const reportVideoRefused = defineEndpoint({
  route: "POST /api/jukebox/videos/:videoId/refused",
  body: z.object({ code: z.number().int() }),
  response: z.object({
    status: z.enum(["ok", "gone", "not-embeddable"]).nullable(),
  }),
});

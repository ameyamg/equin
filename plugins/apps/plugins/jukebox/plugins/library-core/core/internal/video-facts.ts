import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import {
  EmbedStatusSchema,
  VideoIdSchema,
} from "@plugins/integrations/plugins/youtube/core";

// What the video ledger (`jukebox_videos`) knows about one video, as a song's
// info card reads it: each source's own evidence with its date, and the
// video's name. Read only while a card is open.

export const VideoFactsQuerySchema = z.object({ videoId: VideoIdSchema });
export type VideoFactsQuery = z.infer<typeof VideoFactsQuerySchema>;

/** One source's last answer about the video. */
const EvidenceSchema = z.object({
  /** The verdict it decided; null when its code says nothing about the video. */
  status: EmbedStatusSchema.nullable(),
  /** The code it answered (the IFrame API's `onError` code, oEmbed's HTTP status). */
  code: z.number().int(),
  /**
   * When it last answered (ISO instant). The ledger keeps each source's last
   * answer only: not when the video first stopped playing.
   */
  at: z.iso.datetime({ offset: true }),
});
export type VideoEvidence = z.infer<typeof EvidenceSchema>;

export const VideoFactsSchema = z.discriminatedUnion("kind", [
  /** No source has said anything about the video: it is presumed to play. */
  z.object({ kind: z.literal("unknown") }),
  z.object({
    kind: z.literal("known"),
    /** The verdict resolved from both sources (`resolveVideoStatus`). */
    status: EmbedStatusSchema.nullable(),
    /** The player's last refusal; null when it never refused the video. */
    player: EvidenceSchema.nullable(),
    /** oEmbed's last answer; null when it was never asked. */
    oembed: EvidenceSchema.nullable(),
    /** The video's title and channel as oEmbed last named them. */
    title: z.string().nullable(),
    channel: z.string().nullable(),
  }),
]);
export type VideoFacts = z.infer<typeof VideoFactsSchema>;

/** The ledger's facts about one YouTube video, live. */
export const jukeboxVideoFacts = liveValue("jukebox.video-facts", {
  schema: VideoFactsSchema,
  query: VideoFactsQuerySchema,
  load: "on-demand",
});

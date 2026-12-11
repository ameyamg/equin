import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";

/**
 * How a listen ended: `play` — heard for its threshold
 * ({@link listenPlayThreshold}) or to its end; `skip` — left after it started
 * playing and before it counted as a play.
 */
export const ListenKindSchema = z.enum(["play", "skip"]);
export type ListenKind = z.infer<typeof ListenKindSchema>;

/** How long a song is heard before it counts as played (Spotify's and Last.fm's rule of thumb). */
export const LISTEN_PLAY_THRESHOLD_S = 30;

/**
 * Seconds of a song heard before it counts as a play: the threshold, or half
 * a shorter video. `duration` null (not known yet): the threshold.
 */
export function listenPlayThreshold(duration: number | null): number {
  if (duration === null || duration <= 0) return LISTEN_PLAY_THRESHOLD_S;
  return Math.min(LISTEN_PLAY_THRESHOLD_S, duration / 2);
}

/** Record that a song was played or skipped, now. */
export const recordListen = defineEndpoint({
  route: "POST /api/jukebox/songs/:id/listens",
  body: z.object({ kind: ListenKindSchema }),
});

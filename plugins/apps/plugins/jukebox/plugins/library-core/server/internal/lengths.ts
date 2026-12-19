import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@plugins/database/server";
import { executeRows } from "@plugins/database/plugins/sql-rows/core";
import { _jukeboxSongs, _jukeboxVideos } from "./tables";

// ── Video lengths ────────────────────────────────────────────────────────────
//
// How long each video a song links to is, read from YouTube without playing
// it (this plugin's machine half: the `jukebox.videos.lengths` job, yt-dlp)
// and kept in the video ledger, so a song keeps its length after its video is
// removed. The songs window joins it in as `length`.

/** One video's length as YouTube answered it. */
export type RecordedLength =
  | { videoId: string; kind: "length"; ms: number }
  /** YouTube has none to give (unavailable, a live stream): known unknown. */
  | { videoId: string; kind: "none" }
  /** None now, but maybe later: asked again after `LENGTH_RETRY_MS`. */
  | { videoId: string; kind: "retry" };

/**
 * How long a `retry` answer rests before the video is asked again — by the
 * next run (a song linked, a boot of main), never by a timer of its own.
 */
export const LENGTH_RETRY_MS = 24 * 60 * 60 * 1000;

/**
 * Up to `limit` videos a song links to whose length is due: never asked, or
 * a `retry` whose rest is over — in id order. Not a video oEmbed found
 * removed (`status` gone): YouTube has no length left to give for it, so it
 * stays unknown without a request.
 */
export async function videosWithoutLength(limit: number): Promise<string[]> {
  const rows = await executeRows(db, {
    query: sql`SELECT DISTINCT s.youtube_id AS id
        FROM ${_jukeboxSongs} s
        LEFT JOIN ${_jukeboxVideos} v ON v.video_id = s.youtube_id
       WHERE s.youtube_id IS NOT NULL
         AND (v.length_checked_at IS NULL OR v.length_retry_after <= now())
         AND v.status IS DISTINCT FROM 'gone'
       ORDER BY s.youtube_id
       LIMIT ${limit}`,
    row: z.object({ id: z.string() }),
  });
  return rows.map((r) => r.id);
}

/**
 * Record YouTube's answers in one upsert. A `none` or `retry` never erases a
 * length read before: a video removed since keeps the length it had.
 */
export async function recordVideoLengths(
  answers: readonly RecordedLength[],
): Promise<void> {
  if (answers.length === 0) return;
  const now = new Date();
  const retryAfter = new Date(now.getTime() + LENGTH_RETRY_MS);
  await db
    .insert(_jukeboxVideos)
    .values(
      answers.map((a) => ({
        videoId: a.videoId,
        lengthMs: a.kind === "length" ? a.ms : null,
        lengthCheckedAt: now,
        lengthRetryAfter: a.kind === "retry" ? retryAfter : null,
      })),
    )
    .onConflictDoUpdate({
      target: _jukeboxVideos.videoId,
      set: {
        lengthMs: sql`coalesce(excluded.length_ms, ${_jukeboxVideos.lengthMs})`,
        lengthCheckedAt: sql`excluded.length_checked_at`,
        lengthRetryAfter: sql`excluded.length_retry_after`,
      },
    });
}

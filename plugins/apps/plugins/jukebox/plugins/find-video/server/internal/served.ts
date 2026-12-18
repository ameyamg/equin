import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { serveValue } from "@plugins/network/plugins/live/server";
import {
  jukeboxVideoSearch,
  videoSearchKey,
  type VideoSearchQuery,
  type VideoSearchState,
} from "../../core";
import { _jukeboxVideoSearches } from "./tables";

/** The search's state, from its row (none: never asked). */
export async function loadVideoSearch(
  query: VideoSearchQuery,
): Promise<VideoSearchState> {
  const [row] = await db
    .select()
    .from(_jukeboxVideoSearches)
    .where(eq(_jukeboxVideoSearches.key, videoSearchKey(query)));
  if (!row) return { kind: "none" };
  switch (row.status) {
    case "searching":
      return {
        kind: "searching",
        startedAt: row.startedAt,
        previous: row.matches,
      };
    case "found":
      if (row.matches === null || row.finishedAt === null) {
        throw new Error(`video search ${row.key} found without matches`);
      }
      return { kind: "found", matches: row.matches, at: row.finishedAt };
    case "failed":
      if (row.error === null || row.finishedAt === null) {
        throw new Error(`video search ${row.key} failed without its error`);
      }
      return { kind: "failed", error: row.error, at: row.finishedAt };
  }
}

/** `jukebox.video-search`: re-read whenever a search row is written. */
export const jukeboxVideoSearchServed = serveValue(jukeboxVideoSearch, {
  source: "db",
  reads: {
    tables: [_jukeboxVideoSearches],
    reason: "a search's state and matches are its row",
  },
  loader: loadVideoSearch,
});

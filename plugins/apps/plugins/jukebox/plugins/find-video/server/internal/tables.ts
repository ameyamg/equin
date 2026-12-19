import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { z } from "zod";
import {
  parsedJson,
  parsedText,
} from "@plugins/database/plugins/sql-column/server";
import { VideoMatchesSchema } from "../../core";

// A load-order leaf (drizzle-kit's sync loader evaluates it).

export const VideoSearchStatusSchema = z.enum(["searching", "found", "failed"]);

/**
 * Every YouTube search run for a Jukebox song's new video, one row per search
 * (`videoSearchKey`: its words and the song it was judged against). A new
 * search of the same words overwrites it. Read through `jukebox.video-search`.
 */
export const _jukeboxVideoSearches = pgTable("jukebox_video_searches", {
  key: text("key").primaryKey(),
  search: text("search").notNull(),
  artist: text("artist").notNull(),
  title: text("title").notNull(),
  /** The song's length (s) the matches were judged against; null when unknown. */
  lengthSec: integer("length_sec"),
  status: parsedText("status", VideoSearchStatusSchema).notNull(),
  /** The last answer's matches, best first; kept while the next search runs. Null before any. */
  matches: parsedJson("matches", VideoMatchesSchema.nullable()),
  /** Why the last search failed; null unless `status` is `failed`. */
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

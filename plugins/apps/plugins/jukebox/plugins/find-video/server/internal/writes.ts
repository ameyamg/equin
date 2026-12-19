import { and, eq, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  VIDEO_SEARCH_FRESH_MS,
  VIDEO_SEARCH_STALE_MS,
  videoSearchKey,
  type VideoMatch,
  type VideoSearchQuery,
} from "../../core";
import { _jukeboxVideoSearches } from "./tables";

/**
 * Mark a search `searching` (its last matches kept), unless nothing should
 * run: one still searching (started less than `VIDEO_SEARCH_STALE_MS` ago),
 * or — without `refresh` — an answer younger than `VIDEO_SEARCH_FRESH_MS`.
 * Answers whether the caller must start the search's run. One statement, so
 * two opens of the same dialog start one run.
 */
export async function beginVideoSearch(
  query: VideoSearchQuery,
  refresh: boolean,
): Promise<"start" | "running" | "fresh"> {
  const key = videoSearchKey(query);
  const now = new Date();
  const staleBefore = new Date(now.getTime() - VIDEO_SEARCH_STALE_MS);
  const freshAfter = new Date(now.getTime() - VIDEO_SEARCH_FRESH_MS);
  const t = _jukeboxVideoSearches;
  const [claimed] = await db
    .insert(t)
    .values({
      key,
      search: query.search.trim(),
      artist: query.artist.trim(),
      title: query.title.trim(),
      lengthSec: query.lengthSec,
      status: "searching",
      matches: null,
      error: null,
      startedAt: now,
      finishedAt: null,
    })
    .onConflictDoUpdate({
      target: t.key,
      set: { status: "searching", error: null, startedAt: now },
      setWhere: and(
        sql`NOT (${t.status} = 'searching' AND ${t.startedAt} > ${staleBefore})`,
        refresh
          ? undefined
          : sql`NOT (${t.status} = 'found' AND ${t.finishedAt} > ${freshAfter})`,
      ),
    })
    .returning({ key: t.key });
  if (claimed) return "start";
  const [row] = await db
    .select({ status: t.status })
    .from(t)
    .where(eq(t.key, key));
  return row?.status === "searching" ? "running" : "fresh";
}

/** The search answered: its matches, best first. */
export async function finishVideoSearch(
  query: VideoSearchQuery,
  matches: VideoMatch[],
): Promise<void> {
  await db
    .update(_jukeboxVideoSearches)
    .set({ status: "found", matches, error: null, finishedAt: new Date() })
    .where(eq(_jukeboxVideoSearches.key, videoSearchKey(query)));
}

/**
 * The search failed: its last matches stay, the error is shown. Only a
 * search still `searching` moves — a run's end that comes after its answer
 * (or after a newer search's start wrote over it) changes nothing.
 */
export async function failVideoSearch(
  query: VideoSearchQuery,
  error: string,
): Promise<void> {
  await db
    .update(_jukeboxVideoSearches)
    .set({ status: "failed", error, finishedAt: new Date() })
    .where(
      and(
        eq(_jukeboxVideoSearches.key, videoSearchKey(query)),
        eq(_jukeboxVideoSearches.status, "searching"),
      ),
    );
}

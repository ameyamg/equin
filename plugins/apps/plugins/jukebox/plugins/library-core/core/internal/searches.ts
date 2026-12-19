import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { liveValue } from "@plugins/network/plugins/live/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";

// The library's search (the app's top search): what was searched lately,
// offered when the field is focused with nothing typed.

/** How many recent searches are kept and offered. */
export const RECENT_SEARCHES_MAX = 5;

/** The longest query kept. */
export const SEARCH_QUERY_MAX = 200;

export const RecentSearchesSchema = z.object({
  /** The latest searches, newest first, each once (as typed, trimmed). */
  queries: cappedList(z.string(), { max: RECENT_SEARCHES_MAX }),
});
export type RecentSearches = z.infer<typeof RecentSearchesSchema>;

/** The recent searches, live. */
export const jukeboxRecentSearches = liveValue("jukebox.recent-searches", {
  schema: RecentSearchesSchema,
});

/**
 * Record a search as acted on (a result picked, or all its songs opened):
 * it becomes the latest recent search; a search already there moves up.
 * Only the latest {@link RECENT_SEARCHES_MAX} are kept.
 */
export const recordSearch = defineEndpoint({
  route: "POST /api/jukebox/searches",
  body: z.object({ query: z.string().trim().min(1).max(SEARCH_QUERY_MAX) }),
});

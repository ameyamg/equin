import { desc, notInArray, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import { serveValue } from "@plugins/network/plugins/live/server";
import {
  jukeboxRecentSearches,
  RECENT_SEARCHES_MAX,
  recordSearch,
} from "../../core";
import { _jukeboxSearches } from "./tables";

export const jukeboxRecentSearchesServed = serveValue(jukeboxRecentSearches, {
  source: "db",
  reads: {
    tables: [_jukeboxSearches],
    reason: "the recent searches are that table's latest rows",
  },
  loader: async () => {
    const rows = await db
      .select({ query: _jukeboxSearches.query })
      .from(_jukeboxSearches)
      .orderBy(desc(_jukeboxSearches.searchedAt))
      .limit(RECENT_SEARCHES_MAX);
    return { queries: rows.map((r) => r.query) };
  },
});

export const handleRecordSearch = implement(recordSearch, async ({ body }) => {
  // Kept as the search reads it — lowercased, one space between words — so
  // "Beatles" and "beatles " are one recent search, not two of the five.
  const query = body.query.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  // Two statements, no transaction: the trim is idempotent (it keeps the
  // latest RECENT_SEARCHES_MAX whatever ran before it), so nothing holds a
  // row lock between them.
  await db
    .insert(_jukeboxSearches)
    .values({ query })
    .onConflictDoUpdate({
      target: _jukeboxSearches.query,
      set: { searchedAt: sql`now()` },
    });
  const kept = db
    .select({ query: _jukeboxSearches.query })
    .from(_jukeboxSearches)
    .orderBy(desc(_jukeboxSearches.searchedAt))
    .limit(RECENT_SEARCHES_MAX);
  await db
    .delete(_jukeboxSearches)
    .where(notInArray(_jukeboxSearches.query, kept));
});

import { defineRetention } from "@plugins/infra/plugins/retention/server";
import { _jukeboxVideoSearches } from "./tables";

/**
 * A search's answer is worth keeping a while (opening the dialog again shows
 * it at once), not forever: one row per distinct search, each up to 20
 * matches. A search still running has no `finished_at` and is never swept.
 */
export const videoSearchRetention = defineRetention({
  table: _jukeboxVideoSearches,
  column: "finishedAt",
  ttlDays: 30,
  perWorktree: true,
});

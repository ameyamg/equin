import { KeepInFork } from "@plugins/database/plugins/admin/server";
import { _statsCommitLines } from "../../server/internal/tables";

/**
 * Every worktree fork copies the stored line stats (and, undeclared because it
 * is one row, `stats_commit_lines_covered` — the tip they cover, which must
 * travel with them). The rows are derived from git and could be rebuilt, but
 * the rebuild is the very cost the table exists to remove: a worktree's first
 * Stats open would re-diff the whole history, ~36 s of git while a person
 * waits (report-1797002569-ia6k5b) — and the warm-up that keeps main's copy
 * fresh is host-scoped, so a fork's history is walked only by that read.
 *
 * What the copy costs (Dec 14): ~10.7 MB restored per fork (8,512 commits,
 * ~1.25 KB each; main's own table reads 18.5 MB, mostly free space the `exts`
 * backfill's UPDATE left behind, which a dump does not carry), at ~86 forks a
 * day. It grows with history, ~50–70 commits a day: ~25–30 MB a year.
 */
export const commitLinesKeptInFork = KeepInFork({
  table: _statsCommitLines,
  reason:
    "Each commit's line stats, diffed once from git. A fork without them re-diffs the whole history on its first lines-changed read (~36 s of git while a person waits — the cost this table removed); ~10.7 MB restored per fork (Dec 14), +~1.25 KB per commit.",
});

import { sql } from "drizzle-orm";
import { boolean, check, integer, pgTable, text } from "drizzle-orm/pg-core";

// The main checkout's line stats. A load-order leaf (no other plugin's tables,
// no top-level await): drizzle-kit's sync loader evaluates it.
//
// A commit's diff never changes once the commit exists, so each commit is
// diffed once (`machine/internal/line-store.ts`) and every chart afterwards is
// one grouped read. Rows are git's own facts — paths and counts as
// `git log --numstat` prints them — with no excluded-paths filter applied: the
// filter is a WHERE of the read, so toggling an excluded path costs nothing.
// What a file's path says that never changes (its extension) is derived once,
// at ingest, beside it: the read only groups.

/**
 * One commit's files: parallel arrays, one entry per file. One row per
 * commit rather than per file: the whole history is ~215k files over ~8.5k
 * commits (Dec 11), and a row per file keyed by sha and path took 74 MB (its
 * index 44 MB) — an eighth of main's database, copied into every worktree's
 * fork — where a row per commit is ~18 MB before TOAST compresses it. A
 * commit that changed no file (a merge, an empty commit) has empty arrays.
 * Four parallel arrays, counting `exts`.
 */
export const _statsCommitLines = pgTable(
  "stats_commit_lines",
  {
    sha: text("sha").primaryKey(),
    /** As numstat prints them; a rename reads `dir/{old => new}/file`. */
    paths: text("paths").array().notNull(),
    /** 0 for a binary file (numstat prints `-`). */
    added: integer("added").array().notNull(),
    removed: integer("removed").array().notNull(),
    /**
     * Each file's extension as the lines-by-extension chart groups it
     * (`extOf` in `machine/internal/line-store.ts`). Derived at ingest: on
     * every read it was two regexes per file over the whole history, ~0.5 s
     * of a 0.6–0.75 s read (report-1797259472-zof37n).
     */
    exts: text("exts").array().notNull(),
  },
  (t) => [
    check(
      "stats_commit_lines_parallel",
      sql`cardinality(${t.paths}) = cardinality(${t.added}) AND cardinality(${t.paths}) = cardinality(${t.removed}) AND cardinality(${t.paths}) = cardinality(${t.exts})`,
    ),
  ],
);

/**
 * How far the stored commits cover the main checkout's history: every commit
 * reachable from `tip` is stored. One row (table-mirror's singleton idiom),
 * moved forward chunk by chunk in the transaction that stores the chunk.
 */
export const _statsCommitLinesCovered = pgTable(
  "stats_commit_lines_covered",
  {
    /** Always true: the table holds one row. */
    singleton: boolean("singleton").primaryKey().default(true),
    tip: text("tip").notNull(),
  },
  (t) => [check("stats_commit_lines_covered_one_row", sql`${t.singleton}`)],
);

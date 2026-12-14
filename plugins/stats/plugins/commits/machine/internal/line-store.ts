import { eq, sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { z } from "zod";
import { executeRows } from "@plugins/database/plugins/sql-rows/core";
import {
  _statsCommitLines,
  _statsCommitLinesCovered,
} from "../../server/internal/tables";
import type { CommitFiles } from "./parse-log";

// The stored line stats: which tip they cover, a chunk of commits written with
// the tip it brings them to, and the one grouped read every chart makes.

/** The tip every stored commit is reachable from, or null when none is stored. */
export async function readCoveredTip(
  db: NodePgDatabase,
): Promise<string | null> {
  const [row] = await db
    .select({ tip: _statsCommitLinesCovered.tip })
    .from(_statsCommitLinesCovered);
  return row?.tip ?? null;
}

/** Commits per INSERT: 5 bind parameters each, far under Postgres's 65,535. */
const INSERT_COMMITS = 1_000;

/**
 * Store one chunk of commits and move the covered tip from `from` to `to`, in
 * one transaction — only if the covered tip is still `from` (compare-and-set
 * under the row's lock). Two backends on one database (main's old and new slot
 * across a switch) may walk at once: the second to land finds the tip moved
 * and answers `false`, so its caller re-reads where it stands. A commit
 * already stored keeps its row: its files are git's facts, written once.
 */
export async function storeChunk(
  db: NodePgDatabase,
  chunk: { from: string | null; to: string; commits: CommitFiles[] },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ tip: _statsCommitLinesCovered.tip })
      .from(_statsCommitLinesCovered)
      .for("update");
    if ((row?.tip ?? null) !== chunk.from) return false;
    for (let i = 0; i < chunk.commits.length; i += INSERT_COMMITS) {
      await tx
        .insert(_statsCommitLines)
        .values(
          chunk.commits.slice(i, i + INSERT_COMMITS).map((c) => ({
            sha: c.sha,
            paths: c.files.map((f) => f.path),
            added: c.files.map((f) => f.added),
            removed: c.files.map((f) => f.removed),
            exts: c.files.map((f) => extOf(f.path)),
          })),
        )
        .onConflictDoNothing();
    }
    if (row === undefined) {
      // Two first walks race for the row: FOR UPDATE locked nothing, so the
      // loser's insert conflicts — it lost the compare-and-set. The commits it
      // stored above are still true, so they are kept.
      const inserted = await tx
        .insert(_statsCommitLinesCovered)
        .values({ tip: chunk.to })
        .onConflictDoNothing()
        .returning({ tip: _statsCommitLinesCovered.tip });
      return inserted.length > 0;
    }
    await tx
      .update(_statsCommitLinesCovered)
      .set({ tip: chunk.to })
      .where(eq(_statsCommitLinesCovered.singleton, true));
    return true;
  });
}

/** A commit's lines per extension, as the read groups them. */
export interface StoredCommitLines {
  added: number;
  removed: number;
  byExt: Record<string, { added: number; removed: number }>;
}

/** LIKE's default escape character is the backslash. */
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * The files an excluded path leaves out, as `git`'s pathspec reads it: the
 * directory's files for `dir/`; for `name`, the file itself or the directory's
 * files (never `name-other`). Matched against the path numstat prints, so a
 * rename across the prefix (`{research => docs}/n.md`) is kept.
 */
function excludedSql(prefix: string): SQL {
  if (prefix.endsWith("/")) return sql`f.path LIKE ${`${escapeLike(prefix)}%`}`;
  return sql`(f.path = ${prefix} OR f.path LIKE ${`${escapeLike(prefix)}/%`})`;
}

/**
 * The extension a file's lines count under, lowercased, or `(none)`: from the
 * last dot of the file name it has after the commit — numstat prints a rename as
 * `dir/{old.ts => new.tsx}` or `old => new`, so the destination is read out
 * first. Stored at ingest (`exts`): a path's extension never changes. The
 * migration that added the column backfilled it with the same rule in SQL
 * (`20261214_*__stats_commit_lines_exts`), checked equal on main's 215k paths.
 */
export function extOf(path: string): string {
  const dest = path
    .replace(/\{[^{}]* => ([^{}]*)\}/, "$1")
    .replace(/^.* => /, "");
  const ext = /\.[^./]*$/.exec(dest);
  return ext === null ? "(none)" : ext[0].toLowerCase();
}

const LinesRowSchema = z.object({
  sha: z.string(),
  ext: z.string(),
  // sum(integer) is a bigint: node-postgres hands it over as a string.
  added: z.coerce.number(),
  removed: z.coerce.number(),
});

/**
 * Every stored commit's lines per extension, minus the files under
 * `excludedPaths` (path prefixes, as the config holds them). A commit whose
 * every file is excluded — or that changed none — is absent.
 */
export async function readCommitLines(
  db: NodePgDatabase,
  excludedPaths: readonly string[],
): Promise<Map<string, StoredCommitLines>> {
  const kept: SQL = sql.join(
    [sql`true`, ...excludedPaths.map((p) => sql`NOT ${excludedSql(p)}`)],
    sql` AND `,
  );
  const rows = await executeRows(db, {
    query: sql`
      SELECT c.sha, f.ext,
             sum(f.added) AS added, sum(f.removed) AS removed
      FROM ${_statsCommitLines} c,
           unnest(c.paths, c.added, c.removed, c.exts)
             AS f(path, added, removed, ext)
      WHERE ${kept}
      GROUP BY 1, 2`,
    row: LinesRowSchema,
    label: "stats commit lines",
  });
  const bySha = new Map<string, StoredCommitLines>();
  for (const r of rows) {
    let lines = bySha.get(r.sha);
    if (lines === undefined) {
      lines = { added: 0, removed: 0, byExt: {} };
      bySha.set(r.sha, lines);
    }
    lines.added += r.added;
    lines.removed += r.removed;
    lines.byExt[r.ext] = { added: r.added, removed: r.removed };
  }
  return bySha;
}

/**
 * The stored line stats against a real Postgres and a throwaway git repo: a
 * walk from nothing, a walk of the commits since, a walk over several chunks
 * and a merged side branch, a rewritten history, the excluded paths as the
 * read's filter, the extension of a renamed file, and a chunk whose
 * compare-and-set fails.
 *
 * Needs the migration `./equin build` generates from `server/internal/tables.ts`,
 * and the running embedded cluster.
 *
 * Run: `./equin test plugins/stats/plugins/commits/machine`
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { sql } from "drizzle-orm";
import { type TestDb } from "@plugins/database/plugins/db-test-fixture/server/testing";
import { createMigratedTestDb } from "@plugins/database/plugins/db-test-fixture/plugins/migrated/server/testing";
import { GIT } from "@plugins/infra/plugins/paths/server";
import { spawnExpectOk } from "@plugins/infra/plugins/spawn/core";
import { walkLines } from "./commit-log";
import { readCommitLines, readCoveredTip, storeChunk } from "./line-store";

let t: TestDb;
let repo: string;

async function git(...args: string[]): Promise<string> {
  const r = await spawnExpectOk([GIT, "-C", repo, ...args], {
    timeoutMs: 10_000,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
    },
  });
  return r.stdout.trim();
}

/** Write `files` (path → line count) and commit them; the new sha. */
async function commit(files: Record<string, number>): Promise<string> {
  for (const [path, lines] of Object.entries(files)) {
    const file = join(repo, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(
      file,
      Array.from({ length: lines }, (_, i) => `l${i}\n`).join(""),
    );
  }
  await git("add", "-A");
  await git("commit", "-q", "-m", "c");
  return git("rev-parse", "HEAD");
}

beforeAll(async () => {
  t = await createMigratedTestDb({ prefix: "stats_commit_lines_test" });
  repo = await mkdtemp(join(tmpdir(), "stats-commit-lines-"));
  await git("init", "-q", "-b", "main");
});

afterAll(async () => {
  await t?.drop();
  if (repo) await rm(repo, { recursive: true, force: true });
});

beforeEach(async () => {
  await t.db.execute(sql`DELETE FROM stats_commit_lines`);
  await t.db.execute(sql`DELETE FROM stats_commit_lines_covered`);
});

describe("stored line stats", () => {
  test("a walk stores every commit once, and a later walk only the commits since", async () => {
    const a = await commit({ "src/a.ts": 3, "research/n.md": 5 });
    await walkLines(t.db, repo, a, "inherit");
    expect(await readCoveredTip(t.db)).toBe(a);

    const b = await commit({ "src/a.ts": 4, README: 2 });
    await walkLines(t.db, repo, b, "inherit");
    expect(await readCoveredTip(t.db)).toBe(b);

    const lines = await readCommitLines(t.db, []);
    expect(lines.get(a)).toEqual({
      added: 8,
      removed: 0,
      byExt: {
        ".ts": { added: 3, removed: 0 },
        ".md": { added: 5, removed: 0 },
      },
    });
    expect(lines.get(b)).toEqual({
      added: 3,
      removed: 0,
      byExt: {
        ".ts": { added: 1, removed: 0 },
        "(none)": { added: 2, removed: 0 },
      },
    });

    // Excluded paths are the read's filter; a commit left with no file is absent.
    const c = await commit({ "research/n.md": 1 });
    await walkLines(t.db, repo, c, "inherit");
    const filtered = await readCommitLines(t.db, ["research/"]);
    expect(filtered.get(a)?.added).toBe(3);
    expect(filtered.has(c)).toBe(false);
  });

  test("a covered tip past the one read at covers it", async () => {
    const a = await commit({ "x.ts": 1 });
    const b = await commit({ "x.ts": 2 });
    await walkLines(t.db, repo, b, "inherit");
    await walkLines(t.db, repo, a, "inherit");
    expect(await readCoveredTip(t.db)).toBe(b);
  });

  test("a chunk whose starting tip moved underneath it writes nothing", async () => {
    const a = await commit({ "y.ts": 1 });
    expect(await storeChunk(t.db, { from: null, to: a, commits: [] })).toBe(
      true,
    );
    // Another process already moved the tip: this walk started from nothing.
    const stored = await storeChunk(t.db, {
      from: null,
      to: "f".repeat(40),
      commits: [
        {
          sha: "f".repeat(40),
          files: [{ path: "z.ts", added: 1, removed: 0 }],
        },
      ],
    });
    expect(stored).toBe(false);
    expect(await readCoveredTip(t.db)).toBe(a);
    expect((await readCommitLines(t.db, [])).has("f".repeat(40))).toBe(false);
  });

  test("a walk over several chunks stores a merged side branch's commits once", async () => {
    const base = await commit({ "m/base.ts": 1 });
    await git("checkout", "-q", "-b", "side");
    const side = await commit({ "m/side.ts": 2 });
    await git("checkout", "-q", "main");
    const next = await commit({ "m/next.ts": 3 });
    await git("merge", "-q", "--no-ff", "-m", "merge", "side");
    const merge = await git("rev-parse", "HEAD");
    const after = await commit({ "m/after.ts": 4 });
    await walkLines(t.db, repo, after, "inherit", 1);
    expect(await readCoveredTip(t.db)).toBe(after);
    const lines = await readCommitLines(t.db, []);
    expect(lines.get(base)?.added).toBe(1);
    expect(lines.get(side)?.added).toBe(2);
    expect(lines.get(next)?.added).toBe(3);
    expect(lines.get(after)?.added).toBe(4);
    // A merge prints no files: it counts no lines.
    expect(lines.has(merge)).toBe(false);
  });

  test("a rewritten history is walked from where it meets the stored one", async () => {
    const kept = await commit({ "r/kept.ts": 1 });
    const dropped = await commit({ "r/dropped.ts": 2 });
    await walkLines(t.db, repo, dropped, "inherit");
    await git("reset", "-q", "--hard", kept);
    const rewritten = await commit({ "r/rewritten.ts": 5 });
    await walkLines(t.db, repo, rewritten, "inherit");
    expect(await readCoveredTip(t.db)).toBe(rewritten);
    expect((await readCommitLines(t.db, [])).get(rewritten)?.added).toBe(5);
  });

  test("a renamed file counts under the extension it has after the commit, and a bare excluded name is a directory", async () => {
    await commit({ "e/a.ts": 30 });
    await git("mv", "e/a.ts", "e/a.tsx");
    await git("commit", "-q", "-m", "rename");
    const renamed = await git("rev-parse", "HEAD");
    const other = await commit({ "notes-x/n.md": 1, "notes/n.md": 2 });
    await walkLines(t.db, repo, other, "inherit");
    const lines = await readCommitLines(t.db, ["notes"]);
    expect(Object.keys(lines.get(renamed)?.byExt ?? {})).toEqual([".tsx"]);
    expect(lines.get(other)?.added).toBe(1);
  });
});

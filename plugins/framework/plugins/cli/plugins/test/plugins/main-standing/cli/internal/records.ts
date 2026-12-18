import { join } from "node:path";
import { readdir, readFile } from "@plugins/packages/plugins/timed-fs/core";
import {
  parseTestRunRecord,
  testRunRecordOpId,
  type TestRunRecord,
} from "@plugins/framework/plugins/cli/plugins/test/plugins/record/core";
import { testRunRecordsDir } from "@plugins/framework/plugins/cli/plugins/test/data-dirs";

/**
 * Which harvested runs to read, and which of their files to keep.
 *
 * `paths` is required: a reader names the test files it judges, and a record
 * comes back holding only their entries (`files`, `failures`). The whole
 * harvest is ~5,000 records, 0.5 GB of JSON (one full-suite record is 5 MB,
 * mostly its 3,900 files' slow cases): read whole and held, it cost every push
 * in its test gate a 2–2.8 GB footprint (~1 GB live heap), kept for as long
 * as the gate's `./equin test` child waited its turn — six queued pushes held
 * ~16 GB on 2026-12-18 while the host paged (task-1797594114-2b3h5r, from
 * task-1797593197-svonz9). Scoped, a reader holds what it judges.
 */
export interface TestRunQuery {
  /** The test files whose verdicts are wanted (repo-relative). */
  paths: readonly string[];
  /**
   * Only runs not among these op ids — the runs since a
   * {@link listTestRunOpIds} listing. Decided from the file name, unread.
   */
  notIn?: ReadonlySet<string>;
  /** Only runs made in this namespace. */
  slug?: string;
  /** Only runs at this tree. */
  treeHash?: string;
}

/** Records parsed at once: a bound on the raw JSON held, never a latency budget. */
const READ_CONCURRENCY = 16;

async function recordNames(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter(
      (name) => testRunRecordOpId(name) !== null,
    );
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

/**
 * The op id of every harvested run on this host now — the listing only, no
 * record read. Taken before a run, it is the `notIn` that finds that run's
 * record after it.
 */
export async function listTestRunOpIds(): Promise<Set<string>> {
  const names = await recordNames(testRunRecordsDir.path);
  return new Set(names.map((n) => testRunRecordOpId(n)!));
}

/** `json`'s per-file arrays cut to `keep`, before the record is validated. */
export function project(json: unknown, keep: ReadonlySet<string>): unknown {
  if (typeof json !== "object" || json === null) return json;
  const r = json as { files?: unknown; failures?: unknown };
  const only = (list: unknown): unknown =>
    Array.isArray(list)
      ? list.filter(
          (e: unknown) =>
            typeof e === "object" &&
            e !== null &&
            keep.has((e as { path?: unknown }).path as string),
        )
      : list;
  return { ...r, files: only(r.files), failures: only(r.failures) };
}

/**
 * The harvested test runs on this host (the `test-runs` dir, 14 days) that
 * `query` asks for, each holding only the entries of `query.paths`. A record
 * of a newer version is skipped — a newer writer's, left for a newer reader,
 * exactly as the Debug → Tests ingest does. A file that is not a record
 * (truncated, malformed) is named on stderr and left out; only the kept
 * entries are validated, so a malformed entry of another file is not seen.
 */
export async function readTestRunRecords(
  query: TestRunQuery,
): Promise<TestRunRecord[]> {
  const dir = testRunRecordsDir.path;
  const keep = new Set(query.paths);
  const names = (await recordNames(dir)).filter(
    (name) => query.notIn?.has(testRunRecordOpId(name)!) !== true,
  );
  const unreadable: string[] = [];
  const records: TestRunRecord[] = [];
  const readOne = async (name: string): Promise<void> => {
    let raw: string;
    try {
      raw = await readFile(join(dir, name), "utf8");
    } catch (err) {
      // Pruned between the listing and the read: no record.
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      throw err;
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      unreadable.push(name);
      return;
    }
    const parsed = parseTestRunRecord(project(json, keep));
    if (parsed.kind === "newer") return;
    if (parsed.kind === "malformed") {
      unreadable.push(name);
      return;
    }
    const r = parsed.record;
    if (query.slug !== undefined && r.slug !== query.slug) return;
    if (query.treeHash !== undefined && r.treeHash !== query.treeHash) return;
    records.push(r);
  };
  let next = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(READ_CONCURRENCY, names.length) },
      async () => {
        while (next < names.length) await readOne(names[next++]!);
      },
    ),
  );
  // Said, never silent — and never fatal: one truncated file in the shared
  // dir must not refuse every push on the machine. A record the gate needs
  // (its own run's) that is unreadable reads as NO VERDICT, which refuses.
  if (unreadable.length > 0)
    console.error(
      `test records: ${unreadable.length} unreadable test-run record(s) in ${dir} ignored (truncated or not a record): ${unreadable.slice(0, 5).join(", ")}`,
    );
  return records;
}

import {
  readEnv,
  setEnv,
  unsetEnv,
} from "@plugins/infra/plugins/launcher/plugins/env-names/core";
import { asAppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  asNamespace,
  MAIN_WORKTREE_NAME,
} from "@plugins/infra/plugins/namespace/core";
import {
  ORPHAN_GRACE_MS,
  readOrphanTombstones,
  recordOrphanTombstones,
  settleOrphanTombstones,
  soleDeclarationsOf,
} from "./data-dirs-manifest";

const ORIGINAL_DIR = readEnv("DIR");
afterEach(() => {
  if (ORIGINAL_DIR === undefined) unsetEnv("DIR");
  else setEnv("DIR", ORIGINAL_DIR);
});

const GOING = asNamespace("att-1700000000-gone01");
const RECORDED = new Date("2026-12-01T00:00:00.000Z");
const AFTER_GRACE = new Date(RECORDED.getTime() + ORPHAN_GRACE_MS + 1);

/** A temp data root, pointed at, with each namespace's manifest published. */
function root(manifests: Record<string, string[] | string>): string {
  const dir = mkdtempSync(join(tmpdir(), "orphan-tombstones-"));
  setEnv("DIR", dir);
  for (const [ns, keys] of Object.entries(manifests)) {
    mkdirSync(join(dir, "worktrees", ns), { recursive: true });
    writeFileSync(
      join(dir, "worktrees", ns, "data-dirs.json"),
      typeof keys === "string"
        ? keys
        : JSON.stringify({
            version: 1,
            namespace: ns,
            writtenAt: "2026-12-15T00:00:00.000Z",
            keys,
            rootEntries: [],
            logClaims: [],
          }),
    );
  }
  return dir;
}

function makeDir(rootDir: string, key: string): void {
  mkdirSync(join(rootDir, key), { recursive: true });
  writeFileSync(join(rootDir, key, "f"), "x");
}

const stones = (rootDir: string) =>
  asAppPath(join(rootDir, "state", "orphaned-data-dirs"));

test("a removal records what it declared beside main and is on disk", async () => {
  const dir = root({
    [GOING]: [
      "logs/fd-ledger",
      "cache/main-owned",
      "cache/never-made",
      "worktrees/open-kind",
    ],
    [MAIN_WORKTREE_NAME]: ["cache/main-owned"],
  });
  for (const k of ["logs/fd-ledger", "cache/main-owned", "worktrees/open-kind"])
    makeDir(dir, k);
  expect(await soleDeclarationsOf(GOING)).toEqual({
    namespace: GOING,
    keys: ["logs/fd-ledger"],
  });
});

test("a namespace that published no manifest records nothing", async () => {
  root({ [MAIN_WORKTREE_NAME]: [] });
  expect((await soleDeclarationsOf(GOING)).keys).toEqual([]);
});

test("tombstones round-trip", async () => {
  const dir = root({});
  await recordOrphanTombstones(
    stones(dir),
    { namespace: GOING, keys: ["logs/fd-ledger"] },
    RECORDED,
  );
  expect(await readOrphanTombstones(stones(dir))).toEqual([
    {
      version: 1,
      key: "logs/fd-ledger",
      lastDeclaredBy: GOING,
      recordedAt: RECORDED.toISOString(),
    },
  ]);
});

async function settledAfter(
  dir: string,
  keys: string[],
  declared: string[],
  now: Date,
) {
  await recordOrphanTombstones(
    stones(dir),
    { namespace: GOING, keys },
    RECORDED,
  );
  return settleOrphanTombstones({
    dir: stones(dir),
    declared: new Set(declared),
    now,
  });
}

test("after the grace period an unowned orphan moves into deprecated/, never over an earlier one", async () => {
  const dir = root({});
  makeDir(dir, "logs/fd-ledger");
  makeDir(dir, "deprecated/logs/fd-ledger");
  expect(await settledAfter(dir, ["logs/fd-ledger"], [], AFTER_GRACE)).toEqual([
    {
      key: "logs/fd-ledger",
      outcome: "quarantined",
      to: "deprecated/logs/fd-ledger.1",
      lastDeclaredBy: GOING,
    },
  ]);
  expect(existsSync(join(dir, "logs/fd-ledger"))).toBe(false);
  expect(existsSync(join(dir, "deprecated/logs/fd-ledger.1/f"))).toBe(true);
  expect(await readOrphanTombstones(stones(dir))).toEqual([]);
});

test("within the grace period it waits, and keeps its tombstone", async () => {
  const dir = root({});
  makeDir(dir, "cache/x");
  const out = await settledAfter(dir, ["cache/x"], [], RECORDED);
  expect(out[0]!.outcome).toBe("waiting");
  expect(existsSync(join(dir, "cache/x/f"))).toBe(true);
  expect((await readOrphanTombstones(stones(dir))).length).toBe(1);
});

test("declared again by main's registry, a move's old location or a live manifest: dropped, not moved", async () => {
  const dir = root({ "att-1700000000-live01": ["state/live"] });
  for (const k of ["cache/main", "state/moved-from", "state/live"])
    makeDir(dir, k);
  const out = await settledAfter(
    dir,
    ["cache/main", "state/moved-from", "state/live"],
    ["cache/main", "state/moved-from"],
    AFTER_GRACE,
  );
  expect(out).toEqual([
    { key: "cache/main", outcome: "owned", by: MAIN_WORKTREE_NAME },
    {
      key: "state/live",
      outcome: "owned",
      by: "att-1700000000-live01",
    },
    { key: "state/moved-from", outcome: "owned", by: MAIN_WORKTREE_NAME },
  ]);
  for (const k of ["cache/main", "state/moved-from", "state/live"])
    expect(existsSync(join(dir, k, "f"))).toBe(true);
  expect(await readOrphanTombstones(stones(dir))).toEqual([]);
});

test("a directory already gone drops its tombstone", async () => {
  const dir = root({});
  expect(await settledAfter(dir, ["cache/gone"], [], AFTER_GRACE)).toEqual([
    { key: "cache/gone", outcome: "gone" },
  ]);
});

test("an unreadable manifest anywhere holds every move", async () => {
  const dir = root({ "att-1700000000-bad001": "{not json" });
  makeDir(dir, "cache/z");
  const out = await settledAfter(dir, ["cache/z"], [], AFTER_GRACE);
  expect(out[0]!.outcome).toBe("waiting");
  expect(existsSync(join(dir, "cache/z/f"))).toBe(true);
});

test("two removals recording the same key at once both land", async () => {
  const dir = root({});
  await Promise.all([
    recordOrphanTombstones(stones(dir), {
      namespace: "att-1700000000-a00001",
      keys: ["logs/x"],
    }),
    recordOrphanTombstones(stones(dir), {
      namespace: "att-1700000000-b00001",
      keys: ["logs/x"],
    }),
  ]);
  expect((await readOrphanTombstones(stones(dir))).length).toBe(1);
});

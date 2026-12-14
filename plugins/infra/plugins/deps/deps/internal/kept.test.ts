import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AppPath,
  asAppPath,
  joinAppPath,
} from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { defineDep } from "./dep";
import { isDepKept, markDepKept, unmarkDepKept } from "./kept";
import { installPaths, keptPath, type DepStore } from "./store";
import { sweepDeps } from "./sweep";

const DAY = 24 * 60 * 60 * 1000;

let base: AppPath;
let store: DepStore;

beforeEach(() => {
  base = asAppPath(mkdtempSync(join(tmpdir(), "deps-kept-")));
  store = {
    cacheRoot: joinAppPath(base, "cache"),
    locksRoot: joinAppPath(base, "locks"),
  };
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const dep = defineDep({
  id: "opted-in",
  owner: "infra/deps",
  description: "",
  sizeHint: "≈1 MB",
  source: {
    kind: "test",
    label: "test",
    identityPaths: [],
    identityInputs: async () => ({ v: "1" }),
    install: async () => {},
  },
  updates: { none: "a test" },
});

test("a mark round-trips and is forgotten on unmark", async () => {
  expect(await isDepKept(dep, { store })).toBe(false);
  await markDepKept(dep, { store, now: new Date("2026-12-14T00:00:00Z") });
  expect(await isDepKept(dep, { store })).toBe(true);
  await unmarkDepKept(dep, { store });
  expect(await isDepKept(dep, { store })).toBe(false);
  // Unmarking what is not marked is a no-op.
  await unmarkDepKept(dep, { store });
});

test("the sweep leaves the mark beside the identity dirs", async () => {
  await markDepKept(dep, { store });
  // An old identity nothing declares any more, unused for 60 days.
  const old = installPaths(store, dep.id, "0123456789abcdef");
  mkdirSync(old.env, { recursive: true });
  writeFileSync(old.ready, "{}");
  writeFileSync(old.lastUsed, new Date(Date.now() - 60 * DAY).toISOString());
  const report = await sweepDeps({
    store,
    deps: [dep],
    checkouts: [],
    now: new Date(),
    idleMs: DAY,
  });
  expect(report.removed).toEqual([`${dep.id}/0123456789abcdef`]);
  expect(existsSync(old.root)).toBe(false);
  expect(existsSync(keptPath(store, dep.id))).toBe(true);
});

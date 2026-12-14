import {
  afterAll,
  beforeAll,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";
import { asc, eq, lt, sql } from "drizzle-orm";
import {
  DatabaseDriver,
  type DatabaseDriverImpl,
  type Db,
} from "@plugins/database/server";
import type { TestDb } from "@plugins/database/plugins/db-test-fixture/server/testing";
import { createMigratedTestDb } from "@plugins/database/plugins/db-test-fixture/plugins/migrated/server/testing";
import { withHostServices } from "@plugins/framework/plugins/server-core/core/testing";
import { canonicalJson } from "@plugins/network/plugins/live/plugins/canonical-params/core";
import { materializeVersion } from "./chain";
import { recordVersion } from "./record-version";
import { defineHistorySource } from "./registry";
import { rebaseSurvivors } from "./retention";
import { _entityVersions } from "./tables";

// The deck-history shape at the Interview deck's size: 3,000 records of
// ~1.8 KB (~5.4 MB a full snapshot), edited 10–20 records per write — what
// main recorded 66 times on 2026-12-14, 5.4 MB raw (2.3 MB on disk) each.

setDefaultTimeout(300_000);
let t: TestDb;

function throwawayDriver(database: Db): DatabaseDriverImpl {
  const unused = (what: string) => () => {
    throw new Error(`[history record test] ${what} is not used here`);
  };
  return {
    db: () => database,
    ready: async () => {},
    warmPool: async () => {},
    bootDdl: unused("bootDdl"),
    listen: unused("listen"),
    holdSchemaGeneration: unused("holdSchemaGeneration"),
    awaitGenerationsGone: unused("awaitGenerationsGone"),
    awaitOlderProcessesGone: unused("awaitOlderProcessesGone"),
    awaitDeploysSettled: unused("awaitDeploysSettled"),
    settleOwnerBoot: unused("settleOwnerBoot"),
    lastOwnerBoot: unused("lastOwnerBoot"),
  };
}
const inDb = <T>(fn: () => Promise<T>) =>
  withHostServices(
    [DatabaseDriver.provide(throwawayDriver(t.db as unknown as Db))],
    fn,
  );

interface Card {
  id: string;
  payload: { question: string; answer: string };
}
const entities = new Map<string, { name: string; cards: Card[] }>();
const filler = "x".repeat(1700);
const makeDeck = (n: number) => ({
  name: "Interview",
  cards: Array.from({ length: n }, (_, i) => ({
    id: `card-${String(i).padStart(5, "0")}`,
    payload: { question: `q${i}`, answer: filler },
  })),
});

const source = (id: string, coalesce: boolean) =>
  defineHistorySource({
    id,
    coalesce,
    keyedMembers: { cards: ["id"] },
    serialize: (entityId) => {
      const e = entities.get(entityId);
      return Promise.resolve(
        e === undefined ? null : { snapshot: structuredClone(e), label: "v" },
      );
    },
    restore: () => Promise.resolve(),
  });
const DECKS = "test-keyed";
const PAGES = "test-keyed-coalesced";

const rowsOf = (entityId: string) =>
  t.db
    .select({
      id: _entityVersions.id,
      bases: _entityVersions.bases,
      snapshot: _entityVersions.snapshot,
      createdAt: _entityVersions.createdAt,
      raw: sql<number>`octet_length(${_entityVersions.snapshot}::text)`.mapWith(
        Number,
      ),
      disk: sql<number>`pg_column_size(${_entityVersions.snapshot})`.mapWith(
        Number,
      ),
    })
    .from(_entityVersions)
    .where(eq(_entityVersions.entityId, entityId))
    .orderBy(asc(_entityVersions.createdAt));

function edit(entityId: string, step: number, n: number) {
  const e = entities.get(entityId)!;
  for (let i = 0; i < n; i++) {
    const c = e.cards[(step * 37 + i * 101) % e.cards.length]!;
    c.payload = { ...c.payload, question: `${c.payload.question}·${step}` };
  }
}

beforeAll(async () => {
  t = await createMigratedTestDb({ prefix: "history_delta_test" });
  await source(DECKS, false).register();
  await source(PAGES, true).register();
});

afterAll(async () => {
  await t.drop();
});

describe("recordVersion with keyed members", () => {
  test("a 3k-record entity edited 10–20 records a write stores the edit, and every version reads back", async () => {
    const id = "deck-1";
    entities.set(id, makeDeck(3000));
    const states: string[] = [];
    await inDb(async () => {
      await recordVersion(DECKS, id);
      states.push(canonicalJson(entities.get(id)));
      for (let step = 1; step <= 12; step++) {
        edit(id, step, 10 + (step % 3) * 5);
        await recordVersion(DECKS, id);
        states.push(canonicalJson(entities.get(id)));
      }
    });
    const rows = await rowsOf(id);
    expect(rows).toHaveLength(13);
    const [keyframe, ...deltas] = rows;
    expect(keyframe!.bases).toEqual([]);
    for (const [i, d] of deltas.entries()) {
      expect(d.bases).toEqual(rows.slice(0, i + 1).map((r) => r.id));
      // ~35 KB raw at most against a 5.4 MB keyframe.
      expect(d.raw).toBeLessThan(keyframe!.raw / 100);
    }
    console.log(
      `keyframe ${keyframe!.raw} B raw / ${keyframe!.disk} B on disk; deltas raw ${deltas.map((d) => d.raw).join(", ")}; on disk ${deltas.map((d) => d.disk).join(", ")}`,
    );
    for (const [i, r] of rows.entries()) {
      const state = await inDb(() => materializeVersion(t.db as never, r));
      expect(canonicalJson(state)).toBe(states[i]!);
    }
  });

  test("a coalesced write rewrites the newest delta against its own base", async () => {
    const id = "page-1";
    entities.set(id, makeDeck(200));
    await inDb(async () => {
      await recordVersion(PAGES, id, { pin: true }); // a keyframe the rest builds on
      edit(id, 1, 5);
      await recordVersion(PAGES, id);
      edit(id, 2, 5);
      await recordVersion(PAGES, id); // coalesced into the previous one
    });
    const rows = await rowsOf(id);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.bases).toEqual([rows[0]!.id]);
    const state = await inDb(() => materializeVersion(t.db as never, rows[1]!));
    expect(canonicalJson(state)).toBe(canonicalJson(entities.get(id)));
  });

  test("the retention sweep stores whole a kept version built on a deleted one", async () => {
    const id = "deck-2";
    entities.set(id, makeDeck(100));
    const states: string[] = [];
    await inDb(async () => {
      for (let step = 0; step < 5; step++) {
        if (step > 0) edit(id, step, 3);
        await recordVersion(DECKS, id);
        states.push(canonicalJson(entities.get(id)));
      }
    });
    let rows = await rowsOf(id);
    expect(rows.map((r) => r.bases.length)).toEqual([0, 1, 2, 3, 4]);
    // The first two age past the cutoff.
    const cutoff = new Date(Date.now() - 1000);
    for (const [i, r] of rows.slice(0, 2).entries())
      await t.db
        .update(_entityVersions)
        .set({ createdAt: new Date(Date.UTC(2020, 0, 1 + i)) })
        .where(eq(_entityVersions.id, r.id));
    for (const [i, r] of rows.slice(2).entries())
      await t.db
        .update(_entityVersions)
        .set({ createdAt: new Date(cutoff.getTime() + 100 + i) })
        .where(eq(_entityVersions.id, r.id));
    await inDb(() => rebaseSurvivors(cutoff));
    await inDb(() => rebaseSurvivors(cutoff)); // idempotent
    await t.db
      .delete(_entityVersions)
      .where(lt(_entityVersions.createdAt, cutoff));
    rows = await rowsOf(id);
    expect(rows.map((r) => r.bases.length)).toEqual([0, 1, 2]);
    expect(rows[2]!.bases).toEqual([rows[0]!.id, rows[1]!.id]);
    for (const [i, r] of rows.entries()) {
      const state = await inDb(() => materializeVersion(t.db as never, r));
      expect(canonicalJson(state)).toBe(states[i + 2]!);
    }
  });
});

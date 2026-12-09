/**
 * `trashableServe` over a throwaway table, compiled as `serveCollection`
 * compiles it: a window, grouping or count whose filter names no `trashed`
 * lists live rows only, `{ trashed: true }` only the trash, `{ trashed:
 * false }` the live rows again; a by-id read resolves a trashed row.
 *
 * Requires a running Postgres cluster (started by ./equin build).
 * Run: `./equin test plugins/infra/plugins/trash`.
 */

import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { Client } from "pg";
import {
  createTestDb,
  type TestDb,
} from "@plugins/database/plugins/db-test-fixture/server/testing";
import { nullable } from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { liveCollection } from "@plugins/network/plugins/live/core";
import type { QueryDb } from "@plugins/network/plugins/live/plugins/query-resource/server";
import { compileWindowQuery } from "@plugins/network/plugins/live/plugins/query-resource/server/testing";
import { compileCollection } from "@plugins/network/plugins/live/server/testing";
import { trashedField } from "../../core/trashed-field";
import { trashableServe } from "./trashable-serve";

const TABLE = "trashable_items";

const itemsT = pgTable(TABLE, {
  id: text("id").primaryKey(),
  n: integer("n").notNull(),
  kind: text("kind").notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

const items = liveCollection("test.trash.trashable-items", {
  fields: {
    kind: textField({ label: "Kind" }),
    deletedAt: nullable(dateField({ label: "Trashed at" })),
    trashed: trashedField,
  },
  carry: { fields: { id: textField(), n: intField() } },
  id: "id",
  sortable: ["n", "deletedAt"],
  default: { orderBy: [["n", "asc"]], limit: 10 },
  maxLimit: 50,
  count: true,
});

let t: TestDb;
let client: Client;
let db: NodePgDatabase;

beforeAll(async () => {
  t = await createTestDb({ prefix: "trashable_serve" });
  client = new Client({ connectionString: t.connectionString });
  await client.connect();
  db = drizzle(client);
  await db.execute(
    sql.raw(
      `CREATE TABLE ${TABLE} (id text PRIMARY KEY, n integer NOT NULL, kind text NOT NULL, deleted_at timestamptz);
       INSERT INTO ${TABLE} VALUES
         ('a', 1, 'x', NULL),
         ('b', 2, 'x', '2026-12-01T00:00:00Z'),
         ('c', 3, 'y', NULL),
         ('d', 4, 'y', '2026-12-02T00:00:00Z'),
         ('e', 5, 'y', '2026-12-03T00:00:00Z');`,
    ),
  );
});

afterAll(async () => {
  await client?.end();
  await t?.drop();
});

const specs = () =>
  compileCollection(items, {
    from: itemsT,
    ...trashableServe({ deletedAt: itemsT.deletedAt }),
    db: db as unknown as QueryDb,
  });

type Row = { id: string; trashed: boolean; deletedAt: Date | null };

const windowIds = async (
  q: Parameters<typeof items.window.window.encode>[0],
) => {
  const loader = compileWindowQuery(items.window, specs().window).serverOpts
    .loader;
  const rows = (await loader(items.window.window.encode(q))) as Row[];
  return rows.map((r) => r.id);
};

test("a window naming no `trashed` lists live rows only", async () => {
  expect(await windowIds({})).toEqual(["a", "c"]);
  expect(await windowIds({ where: { kind: "y" } })).toEqual(["c"]);
});

test("`trashed: true` lists only the trash; `trashed: false` the live rows", async () => {
  expect(
    await windowIds({
      where: { trashed: true },
      orderBy: [["deletedAt", "desc"]],
    }),
  ).toEqual(["e", "d", "b"]);
  expect(await windowIds({ where: { trashed: false } })).toEqual(["a", "c"]);
  expect(await windowIds({ where: { trashed: true, kind: "y" } })).toEqual([
    "d",
    "e",
  ]);
});

test("the count and the grouping take the same default", async () => {
  const s = specs();
  const count = (where?: object) =>
    s.count!.loader(items.count.count.encode(where ? { where } : {}));
  expect(await count()).toBe(2);
  expect(await count({ trashed: true })).toBe(3);
  expect(await count({ trashed: false })).toBe(2);
  expect(
    await s.groups.loader(items.groups.groups.encode({ groupBy: "kind" })),
  ).toEqual([
    { value: "x", count: 1 },
    { value: "y", count: 1 },
  ]);
  expect(
    await s.groups.loader(
      items.groups.groups.encode({ groupBy: "kind", where: { trashed: true } }),
    ),
  ).toEqual([
    { value: "y", count: 2 },
    { value: "x", count: 1 },
  ]);
});

test("a by-id read resolves a trashed row, `trashed` set", async () => {
  const loader = compileWindowQuery(items.rows, specs().rows).serverOpts.loader;
  const rows = (await loader(items.rows.point.encode(["a", "b"]))) as Row[];
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  expect(byId.a?.trashed).toBe(false);
  expect(byId.a?.deletedAt).toBeNull();
  expect(byId.b?.trashed).toBe(true);
  expect(byId.b?.deletedAt).toBeInstanceOf(Date);
});

/**
 * Exposed columns against a REAL Postgres: what the recording `QueryDb` of
 * `serve-collection-exposed.test.ts` cannot tell — that the SQL runs. A
 * grouping over an exposed column groups by a `COALESCE(col, $absent)`
 * expression; it is named by its ordinal in GROUP BY / ORDER BY, so its bound
 * `absent` renders once and Postgres reads one expression. Checked for a base
 * exposure (number, absent 0) and a related one (text through the `task`
 * lookup, absent "main"), and a window filter on the absent value.
 *
 * createTestDb() throws loudly when the database is unreachable.
 * Run: `./equin test plugins/network/plugins/live`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { Client } from "pg";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import { defineExtensionShape } from "@plugins/infra/plugins/entity-extensions/core";
import { defineExtension } from "@plugins/infra/plugins/entity-extensions/server";
import {
  createTestDb,
  type TestDb,
} from "@plugins/database/plugins/db-test-fixture/server/testing";
import type { LookupJoin } from "@plugins/network/plugins/live/plugins/query-resource/core";
import type { QueryDb } from "@plugins/network/plugins/live/plugins/query-resource/server";
import { compileWindowQuery } from "@plugins/network/plugins/live/plugins/query-resource/server/testing";
import {
  exposedColumns,
  liveCollection,
  LIVE_COLUMNS_KEY,
} from "@plugins/network/plugins/live/core";
import { compileCollection } from "./serve-collection";

const tasks = pgTable("xpdb_tasks", {
  id: text("id").primaryKey(),
});
const attempts = pgTable("xpdb_attempts", {
  id: text("id").primaryKey(),
  taskId: text("task_id").notNull(),
});
const conversations = pgTable("xpdb_conversations", {
  id: text("id").primaryKey(),
  attemptId: text("attempt_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});
const tasksRef = entityRef("xpdb_tasks", {});
const conversationsRef = entityRef("xpdb_conversations", {
  id: textField(),
  createdAt: dateField({ label: "Created" }),
});

const track = defineExtension(
  tasks,
  "track",
  defineExtensionShape({
    key: "taskId",
    fields: {
      track: enumTextField(["main", "sidequest"] as const, {
        label: "Track",
        default: "main",
      }),
    },
    exposes: { parent: tasksRef, name: "track", fields: { track: {} } },
  }),
  { columns: { track: { default: "main" } } },
);
const usage = defineExtension(
  conversations,
  "usage",
  defineExtensionShape({
    key: "conversationId",
    fields: { cost: intField({ label: "Cost", default: 0 }) },
    exposes: { parent: conversationsRef, name: "usage", fields: { cost: {} } },
  }),
  { columns: { cost: { default: 0 } } },
);
const starred = defineExtension(
  tasks,
  "starred",
  defineExtensionShape({
    key: "taskId",
    fields: {},
    exposes: {
      parent: tasksRef,
      name: "starred",
      presence: {
        id: "starred",
        label: "Starred",
        values: { present: "yes", absent: "no" },
      },
    },
  }),
);

// No declared default, like the thread host's `sideChatOf`: a task with no
// side row reads NULL.
const host = defineExtension(
  tasks,
  "host",
  defineExtensionShape({
    key: "taskId",
    fields: { host: textField({ label: "Host" }) },
    exposes: { parent: tasksRef, name: "host", fields: { host: {} } },
  }),
);

const ownerJoins = [
  {
    kind: "lookup",
    alias: "attempt",
    table: attempts,
    pk: attempts.id,
    on: { from: "base", col: conversations.attemptId },
    required: true,
  } satisfies LookupJoin<"attempt", typeof attempts>,
  {
    kind: "lookup",
    alias: "task",
    table: tasks,
    pk: tasks.id,
    on: { from: "attempt", col: attempts.taskId },
    required: true,
  } satisfies LookupJoin<"task", typeof tasks>,
] as const;

const list = liveCollection("test.live.exposed-db", {
  from: conversationsRef,
  pick: ["createdAt"],
  carry: { pick: ["id"] },
  related: { task: tasksRef },
  id: "id",
  sortable: ["createdAt"],
  default: { orderBy: [["createdAt", "desc"]], limit: 10 },
  maxLimit: 30,
});
const TRACK = "xpdb_tasks_ext_track.track";
const COST = "xpdb_conversations_ext_usage.cost";
const columns = [
  exposedColumns(track.exposure),
  exposedColumns(usage.exposure),
];

let testDb: TestDb;
let client: Client;
let db: NodePgDatabase;

beforeAll(async () => {
  testDb = await createTestDb({ prefix: "live_exposed_db_test" });
  client = new Client({ connectionString: testDb.connectionString });
  await client.connect();
  db = drizzle(client);
  // Three tasks — one sidequest, two main (no track row) — one conversation
  // each, the sidequest's and one main's with a usage row.
  await db.execute(
    sql.raw(
      `CREATE TABLE xpdb_tasks (id text PRIMARY KEY);
       CREATE TABLE xpdb_attempts (id text PRIMARY KEY, task_id text NOT NULL);
       CREATE TABLE xpdb_conversations (id text PRIMARY KEY, attempt_id text NOT NULL,
                                        created_at timestamptz NOT NULL);
       CREATE TABLE xpdb_tasks_ext_track (parent_id text PRIMARY KEY, track text NOT NULL,
         created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
       CREATE TABLE xpdb_conversations_ext_usage (parent_id text PRIMARY KEY, cost integer NOT NULL DEFAULT 0,
         created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
       INSERT INTO xpdb_tasks VALUES ('t1'), ('t2'), ('t3');
       INSERT INTO xpdb_attempts VALUES ('a1', 't1'), ('a2', 't2'), ('a3', 't3');
       INSERT INTO xpdb_conversations VALUES
         ('c1', 'a1', '2026-10-12T10:00:00Z'),
         ('c2', 'a2', '2026-10-12T11:00:00Z'),
         ('c3', 'a3', '2026-10-12T12:00:00Z');
       CREATE TABLE xpdb_tasks_ext_starred (parent_id text PRIMARY KEY,
         created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
       INSERT INTO xpdb_tasks_ext_track (parent_id, track) VALUES ('t1', 'sidequest');
       INSERT INTO xpdb_tasks_ext_starred (parent_id) VALUES ('t2');
       INSERT INTO xpdb_conversations_ext_usage (parent_id, cost) VALUES ('c1', 7), ('c2', 7);
       CREATE TABLE xpdb_tasks_ext_host (parent_id text PRIMARY KEY, host text NOT NULL,
         created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
       INSERT INTO xpdb_tasks_ext_host (parent_id, host) VALUES ('t1', 'apps.x'), ('t2', '  ');`,
    ),
  );
});

afterAll(async () => {
  await client?.end();
  await testDb?.drop();
});

const compiled = () =>
  compileCollection(
    list,
    { from: conversations, joins: ownerJoins, db: db as unknown as QueryDb },
    [],
    [track, usage],
  );

describe("exposed columns on a real database", () => {
  test("a grouping on a related exposure counts the absent value as its own group", async () => {
    const specs = compiled();
    const params = list.groups.groups.encode({
      groupBy: TRACK as never,
      columns,
    });
    expect(await specs.groups.loader(params)).toEqual([
      { value: "main", count: 2 },
      { value: "sidequest", count: 1 },
    ]);
  });

  test("a grouping on a base exposure, under a filter on the related one", async () => {
    const specs = compiled();
    expect(
      await specs.groups.loader(
        list.groups.groups.encode({ groupBy: COST, columns }),
      ),
    ).toEqual([
      { value: 7, count: 2 },
      { value: 0, count: 1 },
    ]);
    expect(
      await specs.groups.loader(
        list.groups.groups.encode({
          groupBy: COST as never,
          where: { [TRACK]: "main" } as never,
          columns,
        }),
      ),
    ).toEqual([
      { value: 0, count: 1 },
      { value: 7, count: 1 },
    ]);
  });

  test("a window filtered on the absent value lists the rows with no side row", async () => {
    const specs = compiled();
    const window = compileWindowQuery(list.window, specs.window).serverOpts;
    const rows = (await window.loader(
      list.window.window.encode({
        where: { [TRACK]: "main" } as never,
        columns,
      }),
    )) as Record<string, unknown>[];
    // The loader hands rows out folded: `$columns[<slice>][<field>]`.
    expect(rows.map((r) => [r.id, r[LIVE_COLUMNS_KEY]])).toEqual([
      [
        "c3",
        {
          xpdb_conversations_ext_usage: { cost: 0 },
          xpdb_tasks_ext_track: { track: "main" },
        },
      ],
      [
        "c2",
        {
          xpdb_conversations_ext_usage: { cost: 7 },
          xpdb_tasks_ext_track: { track: "main" },
        },
      ],
    ]);
  });

  test("a presence field groups and filters by the side row's existence", async () => {
    const STARRED = "xpdb_tasks_ext_starred.starred";
    const specs = compileCollection(
      list,
      { from: conversations, joins: ownerJoins, db: db as unknown as QueryDb },
      [],
      [starred],
    );
    const starredColumns = [exposedColumns(starred.exposure)];
    expect(
      await specs.groups.loader(
        list.groups.groups.encode({
          groupBy: STARRED as never,
          columns: starredColumns,
        }),
      ),
    ).toEqual([
      { value: "no", count: 2 },
      { value: "yes", count: 1 },
    ]);
    const window = compileWindowQuery(list.window, specs.window).serverOpts;
    const rows = (await window.loader(
      list.window.window.encode({
        where: { [STARRED]: "yes" } as never,
        columns: starredColumns,
      }),
    )) as Record<string, unknown>[];
    expect(rows.map((r) => [r.id, r[LIVE_COLUMNS_KEY]])).toEqual([
      ["c2", { xpdb_tasks_ext_starred: { starred: "yes" } }],
    ]);
  });
});

// A clause over an exposed column renders as EXISTS / NOT EXISTS over the
// side row (`JoinPlan.sideRow`, filter's `SideRowTarget`), so Postgres
// estimates it from the rows that join (report-1797551867-hgnt0j). It must
// keep exactly the rows the plain predicate over the LEFT-joined column kept:
// a host with no side row reads the absent value (NULL, or the declared
// default), one with a side row its stored value — a blank one included.
//   c1: track sidequest, cost 7,        host "apps.x"
//   c2: track main (no row), cost 7,    host "  " (blank: empty)
//   c3: track main (no row), cost 0 (no row), host — (no row: NULL)
describe("a filter over an exposed column, rendered over the side row", () => {
  const HOST = "xpdb_tasks_ext_host.host";
  const hostColumns = [...columns, exposedColumns(host.exposure)];
  const cases: [string, unknown, string[]][] = [
    ["host is empty", { [HOST]: { isEmpty: true } }, ["c2", "c3"]],
    ["host is not empty", { [HOST]: { isNotEmpty: true } }, ["c1"]],
    ["host eq", { [HOST]: "apps.x" }, ["c1"]],
    ["host ne", { [HOST]: { ne: "apps.x" } }, ["c2", "c3"]],
    ["host contains", { [HOST]: { contains: "apps" } }, ["c1"]],
    ["host not contains", { [HOST]: { notContains: "apps" } }, ["c2", "c3"]],
    ["track eq its default", { [TRACK]: "main" }, ["c2", "c3"]],
    ["track ne its default", { [TRACK]: { ne: "main" } }, ["c1"]],
    ["track is empty", { [TRACK]: { isEmpty: true } }, []],
    ["cost gt", { [COST]: { gt: 0 } }, ["c1", "c2"]],
    ["cost eq its default", { [COST]: 0 }, ["c3"]],
    ["cost ne its default", { [COST]: { ne: 0 } }, ["c1", "c2"]],
    [
      "an or across two side rows",
      {
        or: [
          { column: HOST, op: "eq", operand: "apps.x" },
          { column: COST, op: "eq", operand: 0 },
        ],
      },
      ["c1", "c3"],
    ],
    [
      "an and across a side row and an absent default",
      { [HOST]: { isEmpty: true }, [COST]: { gt: 0 } },
      ["c2"],
    ],
  ];
  const specs = () =>
    compileCollection(
      list,
      { from: conversations, joins: ownerJoins, db: db as unknown as QueryDb },
      [],
      [track, usage, host],
    );

  for (const [label, where, ids] of cases) {
    test(`${label}: the window keeps exactly ${JSON.stringify(ids)}`, async () => {
      const window = compileWindowQuery(list.window, specs().window).serverOpts;
      const rows = (await window.loader(
        list.window.window.encode({ where, columns: hostColumns } as never),
      )) as Record<string, unknown>[];
      expect(rows.map((r) => r.id as string).sort()).toEqual(ids);
    });
  }

  test("a grouping under a side-row filter counts the same rows", async () => {
    expect(
      await specs().groups.loader(
        list.groups.groups.encode({
          groupBy: TRACK as never,
          where: { [HOST]: { isEmpty: true } } as never,
          columns: hostColumns,
        }),
      ),
    ).toEqual([{ value: "main", count: 2 }]);
  });
});

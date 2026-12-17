// The fork point round trip against the real cluster: `forkDatabase` stamps the
// database it creates, `databaseForkedAt` reads it back, and the stamp sits
// between the rows the fork copied and the rows written after it.
import { afterAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { z } from "zod";
import {
  dropDatabase,
  ensureDatabase,
  forkDatabase,
  openShortLivedClient,
} from "@plugins/database/plugins/admin/server";
import { databaseForkedAt } from "@plugins/database/plugins/fork-point/server";
import {
  executeOne,
  executeRows,
} from "@plugins/database/plugins/sql-rows/core";
import { mintTestDbName } from "@plugins/database/plugins/db-test-fixture/core/testing";
import { createTestDb } from "@plugins/database/plugins/db-test-fixture/server/testing";

const source = mintTestDbName("forkpt_src", process.pid, Date.now());
const target = mintTestDbName("forkpt_dst", process.pid, Date.now());
// Throwaways: the scratch cluster's (decision D46).
const cluster = "scratch";
const sourcePool = await openShortLivedClient(cluster, source);
const targetPool = await openShortLivedClient(cluster, target);
const sourceDb = drizzle(sourcePool);
const targetDb = drizzle(targetPool);

const nowMs = async (exec: typeof sourceDb): Promise<number> =>
  (
    await executeOne(exec, {
      query: sql.raw(
        `SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS ms`,
      ),
      row: z.object({ ms: z.number() }),
      label: "fork-point.test now",
    })
  ).ms;

afterAll(async () => {
  await sourcePool.end();
  await targetPool.end();
  await dropDatabase({ cluster, unserved: target, reason: "a test database" });
  await dropDatabase({ cluster, unserved: source, reason: "a test database" });
});

describe("fork point", () => {
  test("a database never forked has none; its fork is stamped between the copy and its own writes", async () => {
    await ensureDatabase(cluster, source);
    expect(await databaseForkedAt(sourceDb)).toBeNull();
    const beforeFork = await nowMs(sourceDb);

    const outcome = await forkDatabase(
      { cluster, name: source },
      { cluster, name: target },
      {
        tables: [],
        schemas: [],
        kept: [],
        settled: [],
      },
    );
    expect(outcome.kind).toBe("forked");

    const forkedAt = await databaseForkedAt(targetDb);
    expect(forkedAt).not.toBeNull();
    expect(forkedAt!.getTime()).toBeGreaterThan(beforeFork);
    expect(forkedAt!.getTime()).toBeLessThan(await nowMs(targetDb));
    // The source is untouched.
    expect(await databaseForkedAt(sourceDb)).toBeNull();
  });

  test("a SettleOnFork column is written into every copied row before the fork is published, the source untouched; a declared column the database lacks is skipped", async () => {
    const settleSource = await createTestDb({ prefix: "forkpt_settle_src" });
    const settledTarget = mintTestDbName(
      "forkpt_settle",
      process.pid,
      Date.now(),
    );
    const settledPool = await openShortLivedClient(cluster, settledTarget);
    const settledDb = drizzle(settledPool);
    const rows = (exec: Parameters<typeof executeRows>[0]) =>
      executeRows(exec, {
        query: sql.raw(
          "SELECT name, pending FROM fork_settle_rows ORDER BY name",
        ),
        row: z.object({ name: z.string(), pending: z.boolean() }),
        label: "fork-point.test settle rows",
      });
    try {
      await settleSource.db.execute(
        sql.raw(
          "CREATE TABLE fork_settle_rows (name text PRIMARY KEY, pending boolean NOT NULL)",
        ),
      );
      await settleSource.db.execute(
        sql.raw(
          "INSERT INTO fork_settle_rows VALUES ('a-pending', true), ('b-ready', false)",
        ),
      );
      const outcome = await forkDatabase(
        { cluster: settleSource.cluster, name: settleSource.name },
        { cluster, name: settledTarget },
        {
          tables: [],
          schemas: [],
          kept: [],
          settled: [
            { table: "fork_settle_rows", column: "pending", value: false },
            // A branch ahead of the source's schema: reported, not fatal.
            {
              table: "fork_settle_rows",
              column: "not_migrated_yet",
              value: false,
            },
          ],
        },
      );
      expect(outcome.kind).toBe("forked");
      expect(await rows(settledDb)).toEqual([
        { name: "a-pending", pending: false },
        { name: "b-ready", pending: false },
      ]);
      expect(await rows(settleSource.db)).toEqual([
        { name: "a-pending", pending: true },
        { name: "b-ready", pending: false },
      ]);
    } finally {
      await settledPool.end();
      await dropDatabase({
        cluster,
        unserved: settledTarget,
        reason: "a test database",
      });
      await settleSource.drop();
    }
  });
});

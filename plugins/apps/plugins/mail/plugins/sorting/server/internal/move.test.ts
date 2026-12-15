import {
  afterAll,
  beforeAll,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";
import { sql } from "drizzle-orm";
import {
  DatabaseDriver,
  type DatabaseDriverImpl,
  type Db,
} from "@plugins/database/server";
import type { TestDb } from "@plugins/database/plugins/db-test-fixture/server/testing";
import { createMigratedTestDb } from "@plugins/database/plugins/db-test-fixture/plugins/migrated/server/testing";
import { withHostServices } from "@plugins/framework/plugins/server-core/core/testing";
import {
  NO_LIST_HEADERS,
  roleMailboxId,
  type MessageFacts,
  type ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import type { MailThreadOp } from "@plugins/apps/plugins/mail/plugins/cache/core";
import { moveSort, threadSortView, undoMove, type MoveDeps } from "./move";

// "Move to another bundle" (design §1, Corrections): the user's sort is
// written and kept for that message only — the sender's other mail stays the
// model's — a correction recorded, and Undo puts everything back.

setDefaultTimeout(120_000);
let t: TestDb;

function throwawayDriver(database: Db): DatabaseDriverImpl {
  const unused = (what: string) => () => {
    throw new Error(`[mail-sorting move test] ${what} is not used here`);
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

const INBOX = roleMailboxId("inbox");
const SENT = roleMailboxId("sent");

function msg(
  id: string,
  hour: number,
  over: Partial<MessageFacts> = {},
): MessageFacts {
  return {
    id: id as never,
    date: new Date(Date.UTC(2026, 11, 1, hour)),
    mailboxes: [INBOX],
    unread: false,
    starred: false,
    isDraft: false,
    from: { name: "Shop", address: "news@shop.com" },
    list: NO_LIST_HEADERS,
    ...over,
  };
}
const summaryOf = (id: string, messages: MessageFacts[]): ThreadSummary =>
  ({ id, mailboxes: [INBOX], messages }) as unknown as ThreadSummary;

const THREADS: Record<string, ThreadSummary> = {
  // A reply of the user's own, newest: the received message is the one moved.
  t1: summaryOf("t1", [msg("m1", 1), msg("m1-sent", 2, { mailboxes: [SENT] })]),
};

function deps(log: {
  changed: string[];
  applied: MailThreadOp[];
  queued: number;
}): MoveDeps {
  return {
    enabled: () => true,
    summary: async (id) => ({ accountId: "acc", summary: THREADS[id]! }),
    apply: async (ids, op) => {
      log.applied.push(op);
      return op.kind === "labels" && op.remove.length > 0
        ? [
            {
              ids: [...ids],
              op: { kind: "labels", add: op.remove, remove: [] },
            },
          ]
        : [];
    },
    changed: (ids) => log.changed.push(...ids),
    queued: () => (log.queued += 1),
  };
}

const sortRow = (message: string, thread: string, by: string, bundle: string) =>
  t.db.execute(sql`
    insert into mail_message_sorts
      (account_id, message_id, thread_id, state, bundle, needs, by, rule, sender_key, sorted_at)
    values ('acc', ${message}, ${thread}, 'sorted', ${bundle}, false, ${by}, null, 'from:news@shop.com', now())`);

beforeAll(async () => {
  t = await createMigratedTestDb({ prefix: "mail_sorting_move_test" });
  await sortRow("m1", "t1", "model", "promotional");
  // The same sender's other mail: never touched by a move.
  await sortRow("m2", "t2", "model", "promotional");
});
afterAll(async () => {
  await t.drop();
});

const sorts = async () =>
  Object.fromEntries(
    (
      await t.db.execute(
        sql`select message_id, bundle, needs, by, rule from mail_message_sorts order by message_id`,
      )
    ).rows.map((r) => [
      r.message_id,
      `${r.bundle}/${r.needs}/${r.by}/${r.rule}`,
    ]),
  );

describe("moveSort / undoMove", () => {
  test("a move sorts the newest received message by the user and records a correction, nothing else", async () => {
    const log = {
      changed: [] as string[],
      applied: [] as MailThreadOp[],
      queued: 0,
    };
    const undo = await inDb(() =>
      moveSort(
        {
          threadId: "t1",
          bundle: "reading",
          needs: false,
          removeLabels: [],
        },
        deps(log),
      ),
    );
    expect((await sorts()).m1).toBe("reading/false/user/user");
    // The sender's other mail is not moved.
    expect((await sorts()).m2).toBe("promotional/false/model/null");
    const corrections = await t.db.execute(
      sql`select from_bundle, to_bundle, sender_key from mail_sort_corrections`,
    );
    expect(corrections.rows).toEqual([
      {
        from_bundle: "promotional",
        to_bundle: "reading",
        sender_key: "from:news@shop.com",
      },
    ]);
    expect(log.changed).toEqual(["t1"]);
    await inDb(() => undoMove(undo, deps(log)));
    expect((await sorts()).m1).toBe("promotional/false/model/null");
    expect(
      (await t.db.execute(sql`select 1 from mail_sort_corrections`)).rows,
    ).toEqual([]);
  });

  test("a move taking a bundled label off: Undo puts the sort and the label back", async () => {
    const log = {
      changed: [] as string[],
      applied: [] as MailThreadOp[],
      queued: 0,
    };
    const undo = await inDb(() =>
      moveSort(
        {
          threadId: "t1",
          bundle: "purchases",
          needs: true,
          removeLabels: ["L1"],
        },
        deps(log),
      ),
    );
    const after = await sorts();
    expect(after.m1).toBe("purchases/true/user/user");
    expect(after.m2).toBe("promotional/false/model/null");
    expect(log.applied).toEqual([{ kind: "labels", add: [], remove: ["L1"] }]);
    expect(log.changed).toEqual(["t1"]);

    await inDb(() => undoMove(undo, deps(log)));
    expect((await sorts()).m1).toBe("promotional/false/model/null");
    expect(log.applied.at(-1)).toEqual({
      kind: "labels",
      add: ["L1"],
      remove: [],
    });
  });
});

describe("threadSortView", () => {
  test("the newest received message's sort, and the newest sorted fact's card", () => {
    const s = summaryOf("t", [
      msg("a", 1),
      msg("b", 2),
      msg("c", 3, { mailboxes: [SENT] }),
    ]);
    const base = {
      needs: false,
      by: "model" as const,
      links: [],
    };
    const view = threadSortView(
      s,
      new Map([
        [
          "a",
          {
            ...base,
            state: "sorted" as const,
            bundle: "purchases",
            fact: {
              kind: "receipt" as const,
              amount: { amount: 3, currency: "EUR" },
            },
          },
        ],
        [
          "b",
          {
            ...base,
            state: "sorted" as const,
            bundle: "purchases",
            fact: null,
          },
        ],
      ]),
    );
    expect(view.sort).toMatchObject({
      messageId: "b",
      bundle: "purchases",
    });
    expect(view.card?.messageId).toBe("a");
  });

  test("a message with no sort yet reads sorting; held new mail is left out", () => {
    const s = summaryOf("t", [msg("a", 1), msg("b", 2)]);
    const held = {
      state: "held" as const,
      bundle: null,
      needs: null,
      by: null,
      fact: null,
      links: null,
    };
    const view = threadSortView(s, new Map([["b", held]]));
    expect(view.sort).toMatchObject({ messageId: "a", state: "sorting" });
    expect(view.card).toBeNull();
  });
});

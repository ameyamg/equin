import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { sql } from "drizzle-orm";
import {
  DatabaseDriver,
  db,
  type DatabaseDriverImpl,
  type Db,
} from "@plugins/database/server";
import type { TestDb } from "@plugins/database/plugins/db-test-fixture/server/testing";
import { createMigratedTestDb } from "@plugins/database/plugins/db-test-fixture/plugins/migrated/server/testing";
import { withHostServices } from "@plugins/framework/plugins/server-core/core/testing";
import { type ModelSort } from "./model-input";
import { releaseExpiredHolds } from "./hold";
import { applyInvites } from "./invite-facts";
import {
  nextBatch,
  outcomeOf,
  recordBatchFailure,
  requeueFailed,
  sortingCounts,
  writeOutcomes,
  type BatchItem,
  type QueuedSort,
} from "./stage2";

// Stage 2's store on a real database: the queue's order, what an answer
// writes (the sort, the sender memo learning), failures and the re-queue.

setDefaultTimeout(120_000);
let t: TestDb;

function throwawayDriver(database: Db): DatabaseDriverImpl {
  const unused = (what: string) => () => {
    throw new Error(`[mail-sorting stage2 test] ${what} is not used here`);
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

beforeAll(async () => {
  t = await createMigratedTestDb({ prefix: "mail_sorting_stage2_test" });
  // The account Mail serves: only its queued messages are taken.
  await t.db.execute(
    sql`insert into mail_accounts (id, provider_id, address) values ('acc', 'fake', 'me@x.com')`,
  );
});
afterAll(async () => {
  await t.drop();
});

async function queued(
  id: string,
  over: { sender?: string; by?: string; bundle?: string; at?: number } = {},
) {
  await t.db.execute(sql`
    insert into mail_message_sorts
      (account_id, message_id, thread_id, state, bundle, by, sender_key, queued_at)
    values ('acc', ${id}, ${`t-${id}`}, 'sorting', ${over.bundle ?? null},
      ${over.by ?? null}, ${over.sender ?? `from:${id}@x.com`},
      ${new Date(Date.UTC(2026, 11, 1, 0, 0, over.at ?? 0)).toISOString()})`);
}

function item(sort: QueuedSort, links: string[] = []): BatchItem {
  return {
    sort,
    message: {
      ref: "m1",
      from: "x",
      addressed: "to",
      to: [],
      subject: "s",
      date: "d",
      listId: null,
      listUnsubscribe: false,
      autoSubmitted: null,
      precedence: null,
      gmailCategory: null,
      bundleDecided: sort.bundleDecided,
      text: "",
      links: [],
    },
    links: links.map((url) => ({ url, text: "" })),
    sentAt: new Date("2026-12-01T10:00:00Z"),
  };
}

const answer = (over: Partial<ModelSort>): ModelSort => ({
  ref: "m1",
  bundle: "reading",
  needs: false,
  fact: null,
  links: [],
  journey: null,
  ...over,
});

test("the queue answers the longest waiting first, a rule's bundle as decided, only for the account Mail serves", async () => {
  await inDb(async () => {
    await t.db.execute(sql`
      insert into mail_message_sorts (account_id, message_id, thread_id, state, queued_at)
      values ('other', 'z', 't-z', 'sorting', '2026-01-01T00:00:00Z')`);
    await queued("b", { at: 2 });
    await queued("a", { at: 1, by: "rule", bundle: "account" });
    const batch = await nextBatch("old");
    expect(batch.map((b) => b.messageId)).toEqual(["a", "b"]);
    expect(batch[0]!.bundleDecided).toBe("account");
    expect(batch[1]!.bundleDecided).toBeNull();
    expect((await sortingCounts()).waiting).toBe(3);
    await t.db.execute(
      sql`delete from mail_message_sorts where account_id = 'other'`,
    );
  });
});

test("an answer sorts the message; the memo agrees after two sorts of one sender", async () => {
  await inDb(async () => {
    await t.db.execute(sql`delete from mail_message_sorts`);
    await queued("c1", { sender: "list:news.example.com", at: 1 });
    await queued("c2", { sender: "list:news.example.com", at: 2 });
    const [s1, s2] = await nextBatch("old");
    const moved = await writeOutcomes(
      [
        {
          item: item(s1!, ["https://example.com/track"]),
          outcome: outcomeOf(
            item(s1!, ["https://example.com/track"]),
            answer({
              links: [
                { action: "track", n: 1 },
                { action: "open", n: 9 },
              ],
            }),
            "Europe/Paris",
          ),
        },
        { item: item(s2!), outcome: outcomeOf(item(s2!), answer({}), "UTC") },
      ],
      "claude-haiku-test",
      "ask-1",
    );
    expect(moved.sort()).toEqual(["t-c1", "t-c2"]);
    const rows = await t.db.execute(
      sql`select message_id, state, bundle, needs, by, model, links from mail_message_sorts order by message_id`,
    );
    expect(rows.rows).toEqual([
      {
        message_id: "c1",
        state: "sorted",
        bundle: "reading",
        needs: false,
        by: "model",
        model: "claude-haiku-test",
        // A link number past the message's own list is dropped.
        links: [{ action: "track", url: "https://example.com/track" }],
      },
      {
        message_id: "c2",
        state: "sorted",
        bundle: "reading",
        needs: false,
        by: "model",
        model: "claude-haiku-test",
        links: [],
      },
    ]);
    const memo = await t.db.execute(
      sql`select bundle, agree_count, ever_needs, ever_fact from mail_sender_memo where sender_key = 'list:news.example.com'`,
    );
    expect(memo.rows).toEqual([
      {
        bundle: "reading",
        agree_count: 2,
        ever_needs: false,
        ever_fact: false,
      },
    ]);
    expect(await nextBatch("old")).toEqual([]);
  });
});

test("a disagreeing sort starts the memo over; a rule's bundle teaches only needs and facts", async () => {
  await inDb(async () => {
    await queued("d1", { sender: "list:news.example.com", at: 3 });
    await queued("d2", {
      sender: "from:alerts@bank.example",
      by: "rule",
      bundle: "money",
      at: 4,
    });
    const [s1, s2] = await nextBatch("old");
    await writeOutcomes(
      [
        {
          item: item(s1!),
          outcome: outcomeOf(item(s1!), answer({ bundle: "updates" }), "UTC"),
        },
        {
          item: item(s2!),
          outcome: outcomeOf(
            item(s2!),
            answer({ bundle: "reading", needs: true }),
            "UTC",
          ),
        },
      ],
      "m",
      "ask-1",
    );
    const memos = await t.db.execute(
      sql`select sender_key, bundle, agree_count, ever_needs from mail_sender_memo order by sender_key`,
    );
    expect(memos.rows).toEqual([
      {
        sender_key: "from:alerts@bank.example",
        bundle: null,
        agree_count: 0,
        ever_needs: true,
      },
      {
        sender_key: "list:news.example.com",
        bundle: "updates",
        agree_count: 1,
        ever_needs: false,
      },
    ]);
    const [rule] = (
      await t.db.execute(
        sql`select bundle, by from mail_message_sorts where message_id = 'd2'`,
      )
    ).rows;
    // The rule's bundle is kept over the model's.
    expect(rule).toEqual({ bundle: "money", by: "rule" });
  });
});

test("a memo naming a bundle that is gone starts over from the next answer", async () => {
  await inDb(async () => {
    await t.db.execute(
      sql`insert into mail_sender_memo (account_id, sender_key, bundle, agree_count, ever_needs, ever_fact)
          values ('acc', 'list:promo.example.com', 'a-gone-bundle', 5, true, true)`,
    );
    await queued("f1", { sender: "list:promo.example.com", at: 5 });
    const [s] = await nextBatch("old");
    await writeOutcomes(
      [
        {
          item: item(s!),
          outcome: outcomeOf(item(s!), answer({ bundle: "updates" }), "UTC"),
        },
      ],
      "m",
      "ask-1",
    );
    const memos = await t.db.execute(
      sql`select bundle, agree_count, ever_needs, ever_fact from mail_sender_memo where sender_key = 'list:promo.example.com'`,
    );
    // Its agreements and flags were about a bundle that is no more.
    expect(memos.rows).toEqual([
      {
        bundle: "updates",
        agree_count: 1,
        ever_needs: false,
        ever_fact: false,
      },
    ]);
  });
});

test("a memo learnt under another prompt keeps counting", async () => {
  await inDb(async () => {
    await t.db.execute(
      sql`insert into mail_sender_memo (account_id, sender_key, bundle, agree_count, ever_needs, ever_fact)
          values ('acc', 'list:kept.example.com', 'updates', 5, true, false)`,
    );
    await queued("k1", { sender: "list:kept.example.com", at: 6 });
    const [s] = await nextBatch("old");
    await writeOutcomes(
      [
        {
          item: item(s!),
          outcome: outcomeOf(item(s!), answer({ bundle: "updates" }), "UTC"),
        },
      ],
      "m",
      "ask-2",
    );
    const memos = await t.db.execute(
      sql`select bundle, agree_count, ever_needs, ever_fact from mail_sender_memo where sender_key = 'list:kept.example.com'`,
    );
    expect(memos.rows).toEqual([
      { bundle: "updates", agree_count: 6, ever_needs: true, ever_fact: false },
    ]);
  });
});

test("failures count per message, fail at their bound, and come back only when asking again can change the answer", async () => {
  await inDb(async () => {
    await t.db.execute(sql`delete from mail_message_sorts`);
    await queued("e1");
    let [s] = await nextBatch("old");
    // An unusable answer: failed at the second.
    expect(
      await recordBatchFailure([s!], "outside schema", "output", "ask-1"),
    ).toEqual([]);
    [s] = await nextBatch("old");
    expect(s!.attempts).toBe(1);
    expect(
      await recordBatchFailure([s!], "outside schema", "output", "ask-1"),
    ).toEqual(["t-e1"]);
    expect(await nextBatch("old")).toEqual([]);
    const counts = await sortingCounts();
    expect(counts.failed).toBe(1);
    expect(counts.lastError).toBe("outside schema");
    // Asked the same thing, it would fail the same way: it stays failed,
    // Claude Code turning ready or not.
    expect(await requeueFailed({ ask: "ask-1", calls: true })).toEqual([]);
    // What the model is asked changed (a build, a new Haiku): tried again.
    expect(await requeueFailed({ ask: "ask-2", calls: false })).toEqual([
      "t-e1",
    ]);
    [s] = await nextBatch("old");
    expect(s!.attempts).toBe(0);
    // A failing call is given three tries.
    await recordBatchFailure([s!], "timeout", "call", "ask-2");
    [s] = await nextBatch("old");
    await recordBatchFailure([s!], "timeout", "call", "ask-2");
    [s] = await nextBatch("old");
    expect(await recordBatchFailure([s!], "timeout", "call", "ask-2")).toEqual([
      "t-e1",
    ]);
    // Not at boot under the same ask; when Claude Code is ready (or daily), yes.
    expect(await requeueFailed({ ask: "ask-2", calls: false })).toEqual([]);
    expect(await requeueFailed({ ask: "ask-2", calls: true })).toEqual([
      "t-e1",
    ]);
  });
});

test("a whole batch's unusable answer fails no one; each of its messages is then tried alone", async () => {
  await inDb(async () => {
    await t.db.execute(sql`delete from mail_message_sorts`);
    await queued("f1", { at: 1 });
    await queued("f2", { at: 2 });
    await queued("f3", { at: 3 });
    const batch = await nextBatch("old");
    expect(batch.map((b) => b.messageId)).toEqual(["f1", "f2", "f3"]);
    // Twice past the bound, still: nobody is blamed for a batch's answer.
    expect(
      await recordBatchFailure(batch, "outside schema", "output", "ask-1"),
    ).toEqual([]);
    // f1 goes alone.
    let solo = await nextBatch("old");
    expect(solo.map((b) => b.messageId)).toEqual(["f1"]);
    // Alone, its own unusable answer fails it.
    expect(
      await recordBatchFailure(solo, "outside schema", "output", "ask-1"),
    ).toEqual(["t-f1"]);
    // f2 is sorted alone, then f3; a fresh message never rides with them.
    await queued("f4", { at: 4 });
    solo = await nextBatch("old");
    expect(solo.map((b) => b.messageId)).toEqual(["f2"]);
    await writeOutcomes(
      [
        {
          item: item(solo[0]!),
          outcome: outcomeOf(item(solo[0]!), answer({}), "UTC"),
        },
      ],
      "haiku",
      "ask-1",
    );
    expect((await nextBatch("old")).map((b) => b.messageId)).toEqual(["f3"]);
    const rows = await t.db.execute(
      sql`select message_id, state, failure, failed_ask from mail_message_sorts where message_id in ('f1', 'f2') order by message_id`,
    );
    expect(rows.rows).toEqual([
      {
        message_id: "f1",
        state: "failed",
        failure: "output",
        failed_ask: "ask-1",
      },
      { message_id: "f2", state: "sorted", failure: null, failed_ask: null },
    ]);
  });
});

test("held new mail is its own lane, sorted while held; a hold that runs out turns sorting", async () => {
  await inDb(async () => {
    await t.db.execute(sql`delete from mail_message_sorts`);
    const learned = new Date(Date.UTC(2026, 11, 1, 1));
    const until = new Date(learned.getTime() + 45_000);
    for (const id of ["h1", "h2"])
      await t.db.execute(sql`
        insert into mail_message_sorts
          (account_id, message_id, thread_id, state, sender_key, queued_at, held_until)
        values ('acc', ${id}, ${`t-${id}`}, 'held', ${`from:${id}@x.com`},
          ${learned.toISOString()}, ${until.toISOString()})`);
    await queued("o1");
    // Disjoint lanes: the drain never takes new mail, new mail's lane never old.
    expect((await nextBatch("old")).map((s) => s.messageId)).toEqual(["o1"]);
    const fresh = await nextBatch("new");
    expect(fresh.map((s) => s.messageId)).toEqual(["h1", "h2"]);
    // Counted as waiting by the health row.
    expect((await sortingCounts()).waiting).toBe(3);
    // h1 sorted inside its hold.
    expect(
      await writeOutcomes(
        [
          {
            item: item(fresh[0]!),
            outcome: outcomeOf(item(fresh[0]!), answer({}), "UTC"),
          },
        ],
        "haiku",
        "ask-1",
      ),
    ).toEqual(["t-h1"]);
    // Before the deadline nothing is released; at it, h2 shows sorting.
    expect(await releaseExpiredHolds(new Date(until.getTime() - 1))).toEqual(
      [],
    );
    expect(await releaseExpiredHolds(until)).toEqual(["t-h2"]);
    const rows = await t.db.execute(
      sql`select message_id, state from mail_message_sorts where message_id in ('h1', 'h2') order by message_id`,
    );
    expect(rows.rows).toEqual([
      { message_id: "h1", state: "sorted" },
      { message_id: "h2", state: "sorting" },
    ]);
    // A hold that ran out is the drain's now, never ahead of mail still held.
    expect(await nextBatch("new")).toEqual([]);
    expect((await nextBatch("old")).map((s) => s.messageId)).toEqual([
      "o1",
      "h2",
    ]);
  });
});

test("a message whose content is stored goes before one that must be read from the provider again", async () => {
  await inDb(async () => {
    await t.db.execute(sql`delete from mail_message_sorts`);
    // r1 waited longest, but its thread's body is not stored (evicted):
    // reading it waits on the provider's idle quota.
    await queued("r1", { at: 1 });
    await queued("r2", { at: 2 });
    await queued("r3", { at: 3 });
    for (const id of ["r2", "r3"]) {
      await t.db.execute(sql`
        insert into mail_threads (account_id, thread_id, version, summary, last_message_at, fetched_at, last_used_at)
        values ('acc', ${`t-${id}`}, 'v', '{}'::jsonb, now(), now(), now())`);
    }
    // r2's stored body holds it; r3's holds only an older message.
    await t.db.execute(sql`
      insert into mail_thread_bodies (account_id, thread_id, version, message_ids, content, bytes, fetched_at)
      values ('acc', 't-r2', 'v', array['r2'], '{}'::jsonb, 1, now()),
             ('acc', 't-r3', 'v', array['older'], '{}'::jsonb, 1, now())`);
    // A readable head takes only readable batch-mates: r2 goes alone.
    expect((await nextBatch("old")).map((b) => b.messageId)).toEqual(["r2"]);
    await t.db.execute(
      sql`delete from mail_message_sorts where message_id = 'r2'`,
    );
    // Nothing readable left: the longest waiting, as before.
    expect((await nextBatch("old")).map((b) => b.messageId)).toEqual([
      "r1",
      "r3",
    ]);
    await t.db.execute(
      sql`delete from mail_threads where account_id = 'acc' and thread_id in ('t-r2', 't-r3')`,
    );
    await t.db.execute(sql`delete from mail_message_sorts`);
  });
});

test("a calendar invite's event is the message's fact over the model's; a later revision moves it, a cancellation clears it", async () => {
  await inDb(async () => {
    await t.db.execute(sql`delete from mail_message_sorts`);
    await t.db.execute(sql`delete from mail_invites`);
    const event = (title: string, start: string) => ({
      kind: "event",
      title,
      startsAt: start,
      allDay: false,
      organizer: "Felix",
    });
    const invite = async (
      id: string,
      o: {
        seq: number;
        cancelled?: boolean;
        fact?: object | null;
        day: number;
      },
    ) => {
      await t.db.execute(sql`
        insert into mail_invites (account_id, message_id, sender_domain, uid, sequence, cancelled, fact, sent_at)
        values ('acc', ${id}, 'cal.com', 'uid-1', ${o.seq}, ${o.cancelled ?? false},
          ${o.fact === null || o.fact === undefined ? null : JSON.stringify(o.fact)}::jsonb,
          ${new Date(Date.UTC(2026, 11, o.day)).toISOString()})`);
    };
    const facts = async () =>
      (
        await t.db.execute(
          sql`select message_id, kind, fact, fact_by from mail_message_sorts order by message_id`,
        )
      ).rows;

    // The invite is read first; the model's answer (a booking with a note)
    // keeps its kind and note, with the invite's title and time.
    await queued("i1", { at: 1 });
    await invite("i1", {
      seq: 0,
      day: 4,
      fact: event("Intro call", "2026-12-08T11:00:00.000Z"),
    });
    const [s1] = await nextBatch("old");
    await writeOutcomes(
      [
        {
          item: item(s1!),
          outcome: outcomeOf(
            item(s1!),
            answer({
              bundle: "updates",
              fact: {
                kind: "booking",
                title: "Call",
                startsAt: { date: "2026-12-09" },
                allDay: true,
                note: "Bring notes",
                type: "other",
              },
            }),
            "UTC",
          ),
        },
      ],
      "claude-haiku-test",
      "ask-1",
    );
    expect(await facts()).toEqual([
      {
        message_id: "i1",
        kind: "booking",
        fact: {
          kind: "booking",
          title: "Intro call",
          startsAt: "2026-12-08T11:00:00.000Z",
          allDay: false,
          note: "Bring notes",
          type: "other",
        },
        fact_by: "invite",
      },
    ]);

    // A rescheduling (SEQUENCE 1) in another message moves the event there.
    await t.db.execute(sql`
      insert into mail_message_sorts (account_id, message_id, thread_id, state, bundle, needs, by, sorted_at)
      values ('acc', 'i2', 't-i2', 'sorted', 'updates', true, 'model', now())`);
    await invite("i2", {
      seq: 1,
      day: 5,
      fact: event("Intro call", "2026-12-10T11:00:00.000Z"),
    });
    const moved = await db.transaction((tx) => applyInvites(tx, "acc", ["i2"]));
    expect(moved.sort()).toEqual(["t-i1", "t-i2"]);
    const after = await facts();
    expect(after[0]).toMatchObject({
      message_id: "i1",
      kind: null,
      fact: null,
      fact_by: "invite",
    });
    expect(after[1]).toMatchObject({
      message_id: "i2",
      kind: "event",
      fact: event("Intro call", "2026-12-10T11:00:00.000Z"),
    });

    // Cancelled: no message carries it; re-applying changes nothing more.
    await t.db.execute(sql`
      insert into mail_message_sorts (account_id, message_id, thread_id, state, bundle, needs, by, sorted_at)
      values ('acc', 'i3', 't-i3', 'sorted', 'updates', false, 'model', now())`);
    await invite("i3", { seq: 1, day: 6, cancelled: true, fact: null });
    await db.transaction((tx) => applyInvites(tx, "acc", ["i3"]));
    expect((await facts()).map((r) => r.fact)).toEqual([null, null, null]);
    expect(
      await db.transaction((tx) => applyInvites(tx, "acc", ["i1", "i2", "i3"])),
    ).toEqual([]);
  });
});

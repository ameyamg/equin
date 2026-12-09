import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";
import { z } from "zod";
import {
  currentCallerKind,
  currentOriginClass,
  installAsyncContextRuntime,
  installSpanContextRuntime,
  recordEntrySpan,
  type EntryContext,
} from "@plugins/infra/plugins/runtime-profiler/core";
import { type TestDb } from "@plugins/database/plugins/db-test-fixture/server/testing";
import { createMigratedTestDb } from "@plugins/database/plugins/db-test-fixture/plugins/migrated/server/testing";
import {
  and as fAnd,
  clause,
  or as fOr,
  type Filter,
} from "@plugins/network/plugins/live/plugins/filter/core";
import {
  createFakeMailProvider,
  type FakeMailProviderOptions,
} from "@plugins/apps/plugins/mail/plugins/provider/server/testing";
import { roleMailboxId } from "@plugins/apps/plugins/mail/plugins/provider/core";
import { mailThreads, type MailThreadRow } from "../../core";
import { createMailCache, type MailWindowQuery } from "./engine";
import {
  attachmentsEnricher,
  defineMailEnricher,
  requiredSettles,
  type MailEnricher,
} from "./enrichment";

// Thread enrichment: a shown thread an enricher wants is read in full once
// per version (from the stored body, else fetched at speculative priority
// into it), its result kept, the row showing it — and a filter it settles
// corrected. On a throwaway database over the fake provider.

const INBOX = roleMailboxId("inbox");
const ana = { name: "Ana", address: "ana@x.test" };
const pdf = {
  filename: "lease.pdf",
  mimeType: "application/pdf",
  bytes: new Uint8Array([1, 2, 3]),
};
const logo = {
  filename: "logo.png",
  mimeType: "image/png",
  bytes: new Uint8Array([9]),
  contentId: "logo@x",
};

let t: TestDb;
beforeAll(async () => {
  t = await createMigratedTestDb({ prefix: "mail_enrich" });
});
afterAll(async () => {
  await t?.drop();
});
beforeEach(async () => {
  await t.db.execute(sql`delete from mail_accounts`);
});
/** Every harness's background runs (sync steps, enrichment), waited out before the next test. */
const open: { settle: () => Promise<void> }[] = [];
afterEach(async () => {
  for (const h of open.splice(0)) await h.settle();
});

/** t1: a real file; t2: an inline image only (a newsletter); t3: plain. */
function mailbox() {
  const at = (i: number) => new Date(Date.UTC(2026, 0, 1, 10, i)).toISOString();
  return [
    {
      id: "t1",
      messages: [
        {
          id: "m1",
          date: at(1),
          from: ana,
          subject: "lease",
          html: "<p>x</p>",
          attachments: [pdf],
        },
      ],
    },
    {
      id: "t2",
      messages: [
        {
          id: "m2",
          date: at(2),
          from: ana,
          subject: "news",
          html: '<img src="cid:logo@x">',
          attachments: [logo],
        },
      ],
    },
    {
      id: "t3",
      messages: [
        { id: "m3", date: at(3), from: ana, subject: "hi", text: "hi" },
      ],
    },
  ];
}

function harness(
  opts: Partial<FakeMailProviderOptions> = {},
  enrichers: { list: readonly MailEnricher[] } = {
    list: [attachmentsEnricher],
  },
  prefetchPerRun = 0,
) {
  const f = createFakeMailProvider({
    threads: mailbox(),
    inlineCountsAsAttachment: true,
    ...opts,
  });
  const notified: string[] = [];
  const enrichmentMoved: string[] = [];
  const background: unknown[] = [];
  const cache = createMailCache({
    db: t.db,
    providers: () => ({ all: [f.definition], chosen: null }),
    refuse: (code, message) => mailThreads.refuse(code, message),
    notifyThreads: (ids) => notified.push(...(ids ?? ["*"])),
    notifyMailboxes: () => {},
    notifyStatus: () => {},
    changeSignal: () => ({
      push: { kind: "none" },
      everyMs: 30_000,
      idleEveryMs: null,
      watching: true,
      ticking: true,
    }),
    onBackgroundError: (_what, err) => background.push(err),
    enqueueOp: async () => {},
    enrichers: () => enrichers.list,
    notifyEnrichment: (ids) => enrichmentMoved.push(...ids),
    ...(prefetchPerRun > 0
      ? { prefetch: { perRun: () => prefetchPerRun } }
      : {}),
  });
  open.push({
    settle: async () => {
      await cache.settled();
      await cache.enrichSettled();
      await cache.prefetchSettled();
    },
  });
  // A body read: the whole thread, or (one message) that message.
  const contentCalls = () =>
    f.calls.filter(
      (c) =>
        c.method === "getThreadContent" || c.method === "getMessageContent",
    );
  return { f, cache, notified, enrichmentMoved, background, contentCalls };
}

const inbox: Filter = clause("mailboxes", "hasAny", [INBOX]) as Filter;
const withFiles: Filter = clause("hasAttachment", "eq", true) as Filter;
const win = (where: Filter, limit = 25): MailWindowQuery => ({ limit, where });

const byId = (rows: MailThreadRow[]) =>
  new Map(rows.map((r) => [r.id as string, r]));

describe("mail cache: thread enrichment", () => {
  test("a shown paperclip row is read in full once, at speculative priority, and names its files", async () => {
    const h = harness();
    const before = byId(await h.cache.window(win(inbox)));
    expect(before.get("t1")!.enriched).toBe(false);
    expect(before.get("t1")!.attachments).toEqual([]);
    // A row no enricher wants is enriched as it is: never read in full.
    expect(before.get("t3")!.enriched).toBe(true);
    await h.cache.enrichSettled();

    expect(h.contentCalls().map((c) => c.priority)).toEqual([
      "speculative",
      "speculative",
    ]);
    expect(h.notified).toContain("t1");
    const after = byId(await h.cache.window(win(inbox)));
    const t1 = after.get("t1")!;
    expect(t1.enriched).toBe(true);
    expect(t1.hasAttachment).toBe(true);
    expect(t1.attachmentCount).toBe(1);
    expect(t1.attachments).toEqual([
      {
        messageId: "m1",
        partId: "1",
        filename: "lease.pdf",
        mimeType: "application/pdf",
        size: 3,
      },
    ]);
    // The inline-only newsletter: confirmed to have no file, paperclip gone.
    expect(after.get("t2")!.enriched).toBe(true);
    expect(after.get("t2")!.hasAttachment).toBe(false);
    expect(h.background).toEqual([]);
  });

  test("a stale row is re-read and enriched, never left pending for a listing that may not come", async () => {
    // Pending is answered from cached candidates and lists nothing: a stale
    // row there waited for good (main, 2026-12-03).
    const enrichers: { list: readonly MailEnricher[] } = { list: [] };
    const h = harness({}, enrichers);
    await h.cache.window(win(inbox));
    await h.cache.enrichSettled();
    await t.db.execute(
      sql`update mail_threads set stale = true where thread_id = 't1'`,
    );
    enrichers.list = [attachmentsEnricher];
    const before = byId(await h.cache.window(win(inbox))).get("t1")!;
    expect(before.enriched).toBe(false);
    await h.cache.enrichSettled();

    const t1 = byId(await h.cache.window(win(inbox))).get("t1")!;
    expect(t1.enriched).toBe(true);
    expect(t1.attachments.map((a) => a.filename)).toEqual(["lease.pdf"]);
    const { rows } = await t.db.execute<{ stale: boolean }>(
      sql`select stale from mail_threads where thread_id = 't1'`,
    );
    expect(rows).toEqual([{ stale: false }]);
    expect(h.background).toEqual([]);
  });

  test("once per version: a flag change keeps the result, a reply re-derives it", async () => {
    const h = harness();
    await h.cache.window(win(inbox));
    await h.cache.enrichSettled();
    expect(h.contentCalls()).toHaveLength(2);

    await h.f.provider.setFlags(h.f.targets(["t1" as never]), {
      unread: false,
    });
    await h.cache.catchUp();
    expect(byId(await h.cache.window(win(inbox))).get("t1")!.enriched).toBe(
      true,
    );
    await h.cache.enrichSettled();
    expect(h.contentCalls()).toHaveLength(2);

    h.f.deliver("t1", {
      id: "m1b",
      date: "2026-01-02T09:00:00Z",
      from: ana,
      subject: "re",
      text: "signed",
      attachments: [{ ...pdf, filename: "signed.pdf" }],
    });
    await h.cache.catchUp();
    const t1 = byId(await h.cache.window(win(inbox))).get("t1")!;
    // The new message may carry a file: pending until read again.
    expect(t1.enriched).toBe(false);
    await h.cache.enrichSettled();
    expect(h.contentCalls()).toHaveLength(3);
    const again = byId(await h.cache.window(win(inbox))).get("t1")!;
    expect(again.attachments.map((a) => a.filename)).toEqual([
      "lease.pdf",
      "signed.pdf",
    ]);
    expect(again.attachmentCount).toBe(2);
  });

  test("With attachments: a thread confirmed to have no file drops out, never before", async () => {
    const h = harness();
    const first = await h.cache.window(win(withFiles));
    // The provider's has:attachment matched the inline image: shown until known.
    expect(first.map((r) => r.id).sort()).toEqual(["t1", "t2"]);
    await h.cache.enrichSettled();
    const after = await h.cache.window(win(withFiles));
    expect(after.map((r) => r.id)).toEqual(["t1"]);
    // Still in the Inbox, without its paperclip.
    expect(byId(await h.cache.window(win(inbox))).has("t2")).toBe(true);
    // A filter that also admits threads without a file keeps it.
    const either = fOr(withFiles, clause("unread", "eq", true) as Filter);
    expect(requiredSettles(either)).toEqual({});
    expect(requiredSettles(fAnd(inbox, withFiles) as Filter)).toEqual({
      hasAttachment: true,
    });
  });

  test("With attachments: a row matched without a paperclip hint (an inline-image newsletter) is checked too, and dropped", async () => {
    const h = harness({ inlineCountsAsAttachment: "query-only" });
    const first = byId(await h.cache.window(win(withFiles)));
    expect([...first.keys()].sort()).toEqual(["t1", "t2"]);
    // No hint on t2, but the view requires a file: it is to be checked.
    expect(first.get("t2")!.hasAttachment).toBe(false);
    expect(first.get("t2")!.enriched).toBe(false);
    await h.cache.enrichSettled();
    expect((await h.cache.window(win(withFiles))).map((r) => r.id)).toEqual([
      "t1",
    ]);
    // Outside that view, t2 was never wanted (no hint): the Inbox reads no body for it.
    const before = h.contentCalls().length;
    const inboxRows = byId(await h.cache.window(win(inbox)));
    expect(inboxRows.get("t3")!.enriched).toBe(true);
    await h.cache.enrichSettled();
    expect(h.contentCalls()).toHaveLength(before);
  });

  test("a view requiring no attachment wants nothing more than its hints", async () => {
    const h = harness({ inlineCountsAsAttachment: "query-only" });
    const none = clause("hasAttachment", "eq", false) as Filter;
    const rows = await h.cache.window(win(none));
    expect(rows.every((r) => r.enriched)).toBe(true);
    await h.cache.enrichSettled();
    expect(h.contentCalls()).toHaveLength(0);
  });

  test("a stored body is enriched from the store: no extra fetch", async () => {
    const list = { list: [] as readonly MailEnricher[] };
    const h = harness({}, list);
    // Opened (its body stored) before any enricher was registered.
    await h.cache.window(win(inbox));
    await h.cache.thread("t1");
    expect(h.contentCalls()).toHaveLength(1);

    list.list = [attachmentsEnricher];
    const rows = byId(await h.cache.window(win(inbox)));
    expect(rows.get("t1")!.enriched).toBe(false);
    await h.cache.enrichSettled();
    // t1 from its stored body; only t2 (never opened) was fetched.
    expect(h.contentCalls()).toHaveLength(2);
    expect(
      byId(await h.cache.window(win(inbox))).get("t1")!.attachments,
    ).toHaveLength(1);
  });

  test("a file the summary's hint missed is enriched once the body is read", async () => {
    const invite = {
      filename: "invite.ics",
      mimeType: "text/calendar",
      bytes: new Uint8Array([1]),
      missedByHint: true as const,
    };
    const threads = mailbox();
    threads[2]!.messages[0] = {
      ...threads[2]!.messages[0]!,
      attachments: [invite],
    };
    const h = harness({ threads });
    const before = byId(await h.cache.window(win(inbox)));
    // The hint says no file: the list never reads t3 for it.
    expect(before.get("t3")!.hasAttachment).toBe(false);
    expect(before.get("t3")!.enriched).toBe(true);

    // Opened: its body names the invite, so it is enriched after all.
    await h.cache.thread("t3");
    const t3 = byId(await h.cache.window(win(inbox))).get("t3")!;
    expect(t3.hasAttachment).toBe(true);
    expect(t3.attachments.map((a) => a.filename)).toEqual(["invite.ics"]);
  });

  test("opening a thread enriches it with the body it fetched; a later run fetches nothing for it", async () => {
    const h = harness();
    await h.cache.thread("t1");
    expect(h.contentCalls()).toHaveLength(1);
    const rows = byId(await h.cache.window(win(inbox)));
    expect(rows.get("t1")!.enriched).toBe(true);
    await h.cache.enrichSettled();
    // Only t2 left to read.
    expect(h.contentCalls()).toHaveLength(2);
  });

  test("a registered enricher runs over the threads it wants, beside the attachments one", async () => {
    const seen: string[] = [];
    const words = defineMailEnricher<{ words: number }>({
      id: "test-words",
      label: "Words",
      wants: () => true,
      derive: (c) => {
        seen.push(c.id);
        return { data: { words: c.messages.length } };
      },
      schema: z.object({ words: z.number() }),
    });
    const h = harness({}, { list: [attachmentsEnricher, words] });
    const rows = await h.cache.window(win(inbox));
    expect(rows.every((r) => !r.enriched)).toBe(true);
    await h.cache.enrichSettled();
    expect(seen.sort()).toEqual(["t1", "t2", "t3"]);
    expect(h.contentCalls()).toHaveLength(3);
    expect((await h.cache.window(win(inbox))).every((r) => r.enriched)).toBe(
      true,
    );
  });

  describe("an enricher's work is its own entry, never the opener's", () => {
    // What runtime-profiler/server installs at boot: entries in an ALS. Only
    // a `loader` entry's queries count as its reads: an enricher's read
    // counted there was a route drift (mail.thread read mail_invites,
    // report-1796411329-w7w2hd).
    const als = new AsyncLocalStorage<EntryContext>();
    beforeAll(() => {
      installSpanContextRuntime({
        run: (ctx, fn) => als.run(ctx, fn),
        current: () => als.getStore(),
      });
      installAsyncContextRuntime({
        root: (fn) => als.exit(fn),
        capture: () => AsyncLocalStorage.snapshot(),
      });
    });
    afterAll(() => {
      installSpanContextRuntime({
        run: (_ctx, fn) => fn(),
        current: () => undefined,
      });
      installAsyncContextRuntime({
        root: (fn) => fn(),
        capture: () => (fn) => fn(),
      });
    });

    test("an open runs each enricher's derive in its own entry, on the opener's lane", async () => {
      const seen: string[] = [];
      const at = () => `${currentCallerKind()} ${currentOriginClass()}`;
      const probe = defineMailEnricher<{ n: number }>({
        id: "test-context",
        label: "Context",
        wants: () => true,
        derive: async (c) => {
          seen.push(at());
          await t.db.execute(sql`select 1`);
          seen.push(at());
          return { data: { n: c.messages.length } };
        },
        schema: z.object({ n: z.number() }),
      });
      const h = harness({}, { list: [probe] });
      await recordEntrySpan("loader", "mail.thread", () =>
        h.cache.thread("t3"),
      );
      expect(seen).toEqual(["bg interactive", "bg interactive"]);
    });
  });

  describe("the rows on screen first", () => {
    /** Eight plain threads, newest last (t8 heads the list). */
    function eight() {
      return Array.from({ length: 8 }, (_, i) => ({
        id: `t${i + 1}`,
        messages: [
          {
            id: `m${i + 1}`,
            date: new Date(Date.UTC(2026, 0, 1, 10, i)).toISOString(),
            from: ana,
            subject: `s${i + 1}`,
            text: "x",
          },
        ],
      }));
    }
    /** An enricher every thread wants, recording the order threads are read in. */
    function recording() {
      const seen: string[] = [];
      const e = defineMailEnricher<{ n: number }>({
        id: "test-order",
        label: "Order",
        wants: () => true,
        derive: (c) => {
          seen.push(c.id);
          return { data: { n: c.messages.length } };
        },
        schema: z.object({ n: z.number() }),
      });
      return { seen, list: { list: [e] as readonly MailEnricher[] } };
    }

    test("without a row on screen: list order", async () => {
      const r = recording();
      const h = harness({ threads: eight() }, r.list);
      await h.cache.window(win(inbox));
      await h.cache.enrichSettled();
      expect(r.seen).toEqual(["t8", "t7", "t6", "t5", "t4", "t3", "t2", "t1"]);
    });

    test("a thread on screen is read before the rows above it; a scroll re-prioritises from the next read", async () => {
      const r = recording();
      const h = harness({ threads: eight() }, r.list);
      // The run's first read (the list's head) waits on the provider, as a
      // speculative read waits on Gmail's idle quota.
      const held = h.f.holdNext("getMessageContent", "speculative");
      await h.cache.window(win(inbox));
      await held.reached;
      expect(h.cache.enrichmentState("t8")).toBe("reading");
      expect(h.cache.enrichmentState("t2")).toBe("queued");
      // Every row was queued (told so), then the head's read started.
      expect(h.enrichmentMoved).toEqual([
        "t8",
        "t7",
        "t6",
        "t5",
        "t4",
        "t3",
        "t2",
        "t1",
        "t8",
      ]);

      // The rows at the foot of the list come on screen.
      const stopT2 = h.cache.shown("t2");
      const stopT1 = h.cache.shown("t1");
      // A second reader of t2 (another tab): it stays on screen until both leave.
      const stopT2b = h.cache.shown("t2");
      stopT2();
      held.release();
      await h.cache.enrichSettled();
      // The read in flight finishes; then what is on screen, in list order;
      // then the rest.
      expect(r.seen).toEqual(["t8", "t2", "t1", "t7", "t6", "t5", "t4", "t3"]);
      expect(h.cache.enrichmentState("t2")).toBe("none");
      stopT1();
      stopT2b();
      // Each thread was told it moved as it was queued, as its read started
      // and as it ended.
      expect(h.enrichmentMoved.filter((id) => id === "t2")).toEqual([
        "t2",
        "t2",
        "t2",
      ]);
    });

    test("a thread that left the screen is no longer first", async () => {
      const r = recording();
      const h = harness({ threads: eight() }, r.list);
      const held = h.f.holdNext("getMessageContent", "speculative");
      await h.cache.window(win(inbox));
      await held.reached;
      const stop = h.cache.shown("t1");
      stop();
      // A stop called twice releases once.
      stop();
      const stopT4 = h.cache.shown("t4");
      held.release();
      await h.cache.enrichSettled();
      expect(r.seen).toEqual(["t8", "t4", "t7", "t6", "t5", "t3", "t2", "t1"]);
      stopT4();
    });

    test("body prefetch waits while a row on screen is still to enrich", async () => {
      const seen: string[] = [];
      // Wanted by the enricher: t1 only (the foot of the list). Every thread
      // is unread in the Inbox, so prefetch wants all eight bodies.
      const only = defineMailEnricher<{ n: number }>({
        id: "test-only-t1",
        label: "Only t1",
        wants: (s) => s.id === "t1",
        derive: (c) => {
          seen.push(c.id);
          return { data: { n: 1 } };
        },
        schema: z.object({ n: z.number() }),
      });
      const unread = eight().map((t) => ({
        ...t,
        messages: t.messages.map((m) => ({ ...m, unread: true })),
      }));
      const h = harness({ threads: unread }, { list: [only] }, 25);
      const stop = h.cache.shown("t1");
      const held = h.f.holdNext("getMessageContent", "speculative");
      await h.cache.window(win(inbox));
      await held.reached;
      // Give a prefetch run every chance to queue its own read.
      for (let i = 0; i < 20; i++)
        await new Promise((res) => setImmediate(res));
      expect(h.contentCalls()).toHaveLength(1);
      held.release();
      await h.cache.enrichSettled();
      await h.cache.prefetchSettled();
      // t1's read was the first; then prefetch read the other seven.
      expect(seen).toEqual(["t1"]);
      expect(h.contentCalls()).toHaveLength(8);
      stop();
    });

    test("a thread with nothing to read stands at none", async () => {
      const h = harness();
      await h.cache.window(win(inbox));
      await h.cache.enrichSettled();
      expect(h.cache.enrichmentState("t1")).toBe("none");
      expect(h.cache.enrichmentState("t3")).toBe("none");
      expect(h.cache.enrichmentState("nope")).toBe("none");
    });
  });
});

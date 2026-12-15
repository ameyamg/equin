import { describe, expect, test } from "bun:test";
import {
  NO_LIST_HEADERS,
  roleMailboxId,
  type Mailbox,
  type MailboxId,
  type MessageFacts,
  type ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import { listIdOf, senderKeyOf } from "./sender-key";
import {
  isSortable,
  heldOnArrival,
  stage1,
  threadDerived,
  threadLabelBundle,
  type MailMessageSort,
} from "./sort";

const INBOX = roleMailboxId("inbox");

function msg(over: Partial<MessageFacts> = {}): MessageFacts {
  return {
    id: "m1" as never,
    date: new Date(Date.UTC(2026, 0, 1)),
    mailboxes: [INBOX],
    unread: true,
    starred: false,
    isDraft: false,
    from: { name: "GitHub", address: "notifications@github.com" },
    list: NO_LIST_HEADERS,
    ...over,
  };
}

describe("sender key", () => {
  test("the List-Id's bracketed id keys a list; else the sender's address", () => {
    expect(listIdOf("Weekly <weekly.example.com>")).toBe("weekly.example.com");
    expect(listIdOf(null)).toBeNull();
    expect(
      senderKeyOf(
        msg({ list: { ...NO_LIST_HEADERS, listId: "News <N.Example.com>" } }),
      ),
    ).toBe("list:n.example.com");
    expect(senderKeyOf(msg())).toBe("from:notifications@github.com");
    expect(senderKeyOf(msg({ from: null }))).toBeNull();
  });
});

describe("stage 1", () => {
  test("nothing decides here: every message waits for the model, a known sender's too", () => {
    for (const from of [
      { name: "GitHub", address: "notifications@github.com" },
      { name: "Footnotes", address: "footnotes@kessel.media" },
      { name: "Ana", address: "ana@gmail.com" },
    ])
      expect(stage1(msg({ from }))).toEqual({
        messageId: "m1",
        state: "sorting",
        bundle: null,
        needs: null,
        by: null,
        rule: null,
      });
  });
  test("sent mail, drafts, spam and trash are never sorted", () => {
    expect(isSortable(msg())).toBe(true);
    expect(isSortable(msg({ isDraft: true }))).toBe(false);
    for (const role of ["sent", "spam", "trash"] as const)
      expect(isSortable(msg({ mailboxes: [roleMailboxId(role)] }))).toBe(false);
  });
});

function box(id: string, parentId: string | null, name = id): Mailbox {
  return {
    id: id as MailboxId,
    name,
    role: null,
    kind: "user",
    parentId: parentId as MailboxId | null,
    counts: null,
    color: null,
  };
}

describe("labels as bundles", () => {
  const tree = new Map(
    [box("work", null), box("proj", "work"), box("home", null)].map((b) => [
      b.id as string,
      b,
    ]),
  );
  test("a sub-label folds into its topmost bundled ancestor", () => {
    const on = { labelsAreBundles: true, labels: {} };
    expect(threadLabelBundle(["proj"], tree, on)).toBe("l:work");
  });
  test("a label switched off is no bundle; its sub-label follows it unless switched on", () => {
    const off = { labelsAreBundles: true, labels: { work: false } };
    expect(threadLabelBundle(["proj"], tree, off)).toBeNull();
    const projOn = {
      labelsAreBundles: true,
      labels: { work: false, proj: true },
    };
    expect(threadLabelBundle(["proj"], tree, projOn)).toBe("l:proj");
    expect(
      threadLabelBundle([INBOX, "home"], tree, {
        labelsAreBundles: false,
        labels: {},
      }),
    ).toBeNull();
  });
});

describe("a thread's derived columns", () => {
  const summary = (messages: MessageFacts[]): ThreadSummary =>
    ({ id: "t", mailboxes: [INBOX], messages }) as unknown as ThreadSummary;
  const sort = (
    id: string,
    over: Partial<MailMessageSort>,
  ): MailMessageSort => ({
    messageId: id,
    state: "sorted",
    bundle: "code",
    needs: false,
    by: "rule",
    rule: "npm",
    ...over,
  });
  const at = (i: number) => new Date(Date.UTC(2026, 0, 1, i));
  const NOW = new Date(Date.UTC(2026, 0, 2));
  const NO_FACT = { kind: null, when: null, fact: null, held: false };
  test("the newest sorted message's bundle and needs; sorting while the newest is not sorted", () => {
    const s = summary([
      msg({ id: "a" as never, date: at(1) }),
      msg({ id: "b" as never, date: at(2) }),
    ]);
    const sorts = new Map([
      ["a", sort("a", {})],
      ["b", sort("b", { state: "sorting", bundle: null, needs: null })],
    ]);
    expect(threadDerived(s, sorts, () => null, NOW)).toEqual({
      sortState: "sorting",
      bundle: "code",
      needsYou: false,
      ...NO_FACT,
    });
  });
  test("a bundled label wins over the sort's bundle, never over needs", () => {
    const s = summary([msg({ id: "a" as never })]);
    const sorts = new Map([["a", sort("a", { needs: true, bundle: null })]]);
    expect(threadDerived(s, sorts, () => "l:work", NOW)).toEqual({
      sortState: "sorted",
      bundle: "l:work",
      needsYou: true,
      ...NO_FACT,
    });
  });
  test("a message with no sort yet reads as sorting; a thread of sent mail only has none", () => {
    expect(threadDerived(summary([msg()]), new Map(), () => null, NOW)).toEqual(
      {
        sortState: "sorting",
        bundle: null,
        needsYou: null,
        ...NO_FACT,
      },
    );
    // A trashed reply is not the thread's newest for sorting: never sorted, it
    // would read "sorting" for good.
    const trashedReply = summary([
      msg({ id: "a" as never, date: at(1) }),
      msg({
        id: "b" as never,
        date: at(2),
        mailboxes: [roleMailboxId("trash")],
      }),
    ]);
    expect(
      threadDerived(
        trashedReply,
        new Map([["a", sort("a", {})]]),
        () => null,
        NOW,
      ),
    ).toEqual({
      sortState: "sorted",
      bundle: "code",
      needsYou: false,
      ...NO_FACT,
    });
    const sent = summary([msg({ mailboxes: [roleMailboxId("sent")] })]);
    expect(threadDerived(sent, new Map(), () => null, NOW)).toEqual({
      sortState: null,
      bundle: null,
      needsYou: null,
      ...NO_FACT,
    });
  });
  test("a thread whose received mail is all held is hidden; a held reply keeps the row as before (no flicker)", () => {
    const fresh = summary([msg({ id: "a" as never, date: at(1) })]);
    expect(
      threadDerived(
        fresh,
        new Map([
          ["a", sort("a", { state: "held", bundle: null, needs: null })],
        ]),
        () => null,
        NOW,
      ),
    ).toEqual({
      sortState: "sorting",
      bundle: null,
      needsYou: null,
      ...NO_FACT,
      held: true,
    });
    const reply = summary([
      msg({ id: "a" as never, date: at(1) }),
      msg({ id: "b" as never, date: at(2) }),
    ]);
    expect(
      threadDerived(
        reply,
        new Map([
          ["a", sort("a", { needs: true, bundle: null })],
          ["b", sort("b", { state: "held", bundle: null, needs: null })],
        ]),
        () => null,
        NOW,
      ),
    ).toEqual({
      sortState: "sorted",
      bundle: null,
      needsYou: true,
      ...NO_FACT,
    });
    // A thread the user started (their sent message shown in Sent): a held
    // reply never hides it; it reads sorting.
    const started = summary([
      msg({
        id: "s" as never,
        date: at(1),
        mailboxes: [roleMailboxId("sent")],
      }),
      msg({ id: "b" as never, date: at(2) }),
    ]);
    expect(
      threadDerived(
        started,
        new Map([
          ["b", sort("b", { state: "held", bundle: null, needs: null })],
        ]),
        () => null,
        NOW,
      ),
    ).toEqual({
      sortState: "sorting",
      bundle: null,
      needsYou: null,
      ...NO_FACT,
    });
    // Its hold ran out: the thread shows, sorting.
    expect(
      threadDerived(
        reply,
        new Map([
          ["a", sort("a", { needs: true, bundle: null })],
          ["b", sort("b", { state: "sorting", bundle: null, needs: null })],
        ]),
        () => null,
        NOW,
      ).sortState,
    ).toBe("sorting");
    // The model could not sort it: the thread shows, marked failed (never
    // "sorting…" for good), its earlier sort still giving needs you.
    const failed = threadDerived(
      reply,
      new Map([
        ["a", sort("a", { needs: true, bundle: null })],
        ["b", sort("b", { state: "failed", bundle: null, needs: null })],
      ]),
      () => null,
      NOW,
    );
    expect(failed.sortState).toBe("failed");
    expect(failed.held).toBe(false);
  });
  test("only new mail the change sync learned is held", () => {
    const now = new Date(Date.UTC(2026, 0, 1, 12));
    const undecided = stage1(msg({}));
    const recent = msg({ date: new Date(now.getTime() - 5 * 60_000) });
    const old = msg({ date: new Date(now.getTime() - 2 * 3_600_000) });
    expect(heldOnArrival(undecided, recent, true, now)).toBe(true);
    expect(heldOnArrival(undecided, recent, false, now)).toBe(false);
    expect(heldOnArrival(undecided, old, true, now)).toBe(false);
    expect(
      heldOnArrival({ ...undecided, state: "sorted" }, recent, true, now),
    ).toBe(false);
  });
  test("the newest sorted message with a fact gives kind, when and fact; an expired code stops needing you", () => {
    const s = summary([
      msg({ id: "a" as never, date: at(1) }),
      msg({ id: "b" as never, date: at(2) }),
    ]);
    const booking = {
      kind: "booking" as const,
      title: "Salsa class",
      startsAt: "2026-01-10T18:00:00.000Z",
      allDay: false,
    };
    const code = {
      kind: "code" as const,
      code: "123456",
      expiresAt: "2026-01-01T02:10:00.000Z",
    };
    // The newest has no fact: the older one's fact is the thread's.
    expect(
      threadDerived(
        s,
        new Map([
          ["a", sort("a", { fact: booking, needs: true })],
          ["b", sort("b", { needs: false })],
        ]),
        () => null,
        NOW,
      ),
    ).toEqual({
      sortState: "sorted",
      bundle: "code",
      needsYou: false,
      kind: "booking",
      when: new Date("2026-01-10T18:00:00.000Z"),
      fact: booking,
      held: false,
    });
    const codeSorts = new Map([
      [
        "b",
        sort("b", {
          fact: code,
          needs: true,
          needsUntil: new Date(code.expiresAt),
        }),
      ],
    ]);
    // In use at 02:05, expired at NOW: re-filed into its bundle, not Done.
    expect(
      threadDerived(s, codeSorts, () => null, new Date("2026-01-01T02:05:00Z"))
        .needsYou,
    ).toBe(true);
    expect(threadDerived(s, codeSorts, () => null, NOW).needsYou).toBe(false);
  });
});

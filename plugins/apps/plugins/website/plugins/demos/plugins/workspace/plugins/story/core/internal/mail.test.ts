import { threadIdKind } from "@plugins/apps/plugins/mail/plugins/provider/core";
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  factOfGiven,
  groupTrips,
  journeyOfGiven,
  MAIL_BUNDLE_IDS,
  type TripMail,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { unsubscribeMethods } from "@plugins/apps/plugins/mail/plugins/unsubscribe/core";
import { DEMO_MAIL } from "./mail";

const { account, labels, threads } = DEMO_MAIL;
const messages = threads.flatMap((t) => t.messages);
/** The workspace demo's `data/` folder, which every `dataPath` is below. */
const DATA_DIR = join(import.meta.dir, "../../../../data");
const ROLES = new Set([
  "inbox",
  "sent",
  "drafts",
  "trash",
  "spam",
  "important",
]);

const minutesAgo = (ago: { days?: number; hours?: number; minutes?: number }) =>
  (ago.days ?? 0) * 1440 + (ago.hours ?? 0) * 60 + (ago.minutes ?? 0);

test("every thread id is a mail thread id, every message id carries demo, all unique", () => {
  // A thread id is the `thread` kind's (Gmail-shaped hex): it is in the URL.
  expect(threads.filter((t) => !threadIdKind.is(t.id))).toEqual([]);
  expect(messages.filter((m) => !m.id.includes("demo"))).toEqual([]);
  const ids = [...threads.map((t) => t.id), ...messages.map((m) => m.id)];
  expect(new Set(ids).size).toBe(ids.length);
});

test("every address is on a .example domain", () => {
  const addresses = [
    account.address,
    ...messages.flatMap((m) =>
      [m.from, ...m.to, ...(m.cc ?? [])].map((p) => p.address),
    ),
  ];
  expect(addresses.filter((a) => !/@[a-z0-9.-]+\.example$/.test(a))).toEqual(
    [],
  );
});

test("no html body loads a remote image", () => {
  for (const m of messages) {
    const html = m.html ?? "";
    expect(html).not.toMatch(/src\s*=\s*["']?\s*(https?:)?\/\//i);
    expect(html).not.toMatch(/url\(\s*["']?\s*(https?:)?\/\//i);
  }
});

test("every label a message uses is declared, its parents too", () => {
  const declared = new Set(labels.map((l) => l.path));
  for (const path of declared) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++)
      expect(declared).toContain(parts.slice(0, i).join("/"));
  }
  const used = messages.flatMap((m) =>
    (m.mailboxes ?? ["inbox"]).filter((b) => !ROLES.has(b)),
  );
  expect(used.filter((p) => !declared.has(p))).toEqual([]);
});

test("a thread's messages are oldest first", () => {
  for (const t of threads) {
    const agos = t.messages.map((m) => minutesAgo(m.ago));
    expect(agos).toEqual([...agos].sort((a, b) => b - a));
    expect(new Set(agos).size).toBe(agos.length);
  }
});

test("Demo's messages are sent or drafts, and only Demo's are", () => {
  for (const m of messages) {
    const boxes = m.mailboxes ?? ["inbox"];
    const own = m.from.address === account.address;
    expect(own).toBe(boxes.includes("sent") || boxes.includes("drafts"));
    expect(m.draft === true).toBe(boxes.includes("drafts"));
  }
});

test("every cid: image has its attachment", () => {
  for (const m of messages) {
    const cids = [...(m.html ?? "").matchAll(/cid:([^"'\s)>]+)/g)].map(
      (x) => x[1],
    );
    const ids = new Set((m.attachments ?? []).map((a) => a.contentId));
    expect(cids.filter((c) => !ids.has(c))).toEqual([]);
  }
});

test("every attachment's dataPath is a file in the demo's data/", () => {
  for (const a of messages.flatMap((m) => m.attachments ?? []))
    if ("dataPath" in a.source)
      expect(existsSync(join(DATA_DIR, a.source.dataPath))).toBe(true);
});

test("three weeks of mail, the newest today", () => {
  expect(threads.length).toBeGreaterThanOrEqual(28);
  const agos = messages.map((m) => minutesAgo(m.ago));
  expect(Math.min(...agos)).toBeLessThan(6 * 60);
  expect(Math.max(...agos)).toBeLessThanOrEqual(21 * 1440);
});

/** Received mail Mail sorts: not sent, not a draft, not in Spam or Trash. */
const sortable = messages.filter((m) => {
  const boxes = m.mailboxes ?? [m.draft ? "drafts" : "inbox"];
  return !m.draft && !["sent", "spam", "trash"].some((b) => boxes.includes(b));
});

test("every received message is sorted with the mail: the demo has no model to ask", () => {
  // One left out would read "sorting…" for good in the demo's Inbox.
  expect(sortable.filter((m) => m.sort === undefined).map((m) => m.id)).toEqual(
    [],
  );
  expect(
    messages
      .filter((m) => !sortable.includes(m) && m.sort !== undefined)
      .map((m) => m.id),
  ).toEqual([]);
});

test("the Inbox shows every bundle", () => {
  const inInbox = sortable.filter((m) =>
    (m.mailboxes ?? ["inbox"]).includes("inbox"),
  );
  const shown = new Set(inInbox.map((m) => m.sort!.bundle));
  expect(MAIL_BUNDLE_IDS.filter((b) => !shown.has(b))).toEqual([]);
});

test("every unsubscribe is a mail, which the demo's provider delivers nowhere", () => {
  // A one-click POST would reach a server; the demo's host has no way to make one.
  const methods = messages.flatMap((m) =>
    m.list?.unsubscribe == null
      ? []
      : [
          [
            m.id,
            unsubscribeMethods({
              unsubscribe: m.list.unsubscribe,
              unsubscribePost: m.list.unsubscribePost ?? null,
            })[0]?.via,
          ],
        ],
  );
  expect(methods.length).toBeGreaterThan(0);
  expect(methods.filter(([, via]) => via !== "mailto")).toEqual([]);
});

test("every card link is on a .example domain", () => {
  const urls = messages.flatMap((m) => (m.sort?.links ?? []).map((l) => l.url));
  expect(
    urls.filter((u) => !/^https:\/\/[a-z0-9.-]+\.example\//.test(u)),
  ).toEqual([]);
});

/** The thread each message is in. */
const threadOf = new Map(
  threads.flatMap((t) => t.messages.map((m) => [m.id, t.id] as const)),
);

/**
 * The trip mails the sorted demo mailbox makes, as the server reads them
 * (`given.ts`' `factOfGiven` / `journeyOfGiven`, then `tripMails`), the
 * visit at `now` in `zone`.
 */
function demoTripMails(now: Date, zone: string): TripMail[] {
  return sortable.flatMap((m) => {
    const sentAt = new Date(now.getTime() - minutesAgo(m.ago) * 60_000);
    const fact =
      m.sort?.fact === undefined
        ? null
        : factOfGiven(m.sort.fact, sentAt, zone);
    const booking = fact?.kind === "booking" ? fact : null;
    const journey =
      m.sort?.journey === undefined
        ? null
        : journeyOfGiven(m.sort.journey, sentAt, zone);
    if (booking === null && journey === null) return [];
    return [
      {
        messageId: m.id,
        threadId: threadOf.get(m.id)!,
        sentAt,
        from: m.from.name ?? m.from.address,
        fact: booking,
        journey,
      },
    ];
  });
}

// The visit's time of day decides which calendar day an `ago` lands on, so
// the trip is checked early, at noon and late (Wednesday 2 December in the
// story: the trip is Friday 11 to Tuesday 15).
test.each(["06:00", "12:00", "22:30"])(
  "the mailbox makes one trip, Lisbon, its return flight moved (visit at %s)",
  (time) => {
    const zone = "Europe/Paris";
    const trips = groupTrips(
      demoTripMails(new Date(`2026-12-02T${time}:00+01:00`), zone),
      zone,
    );
    expect(trips.map((t) => t.name)).toEqual(["Lisbon"]);
    const [trip] = trips;
    expect(
      trip!.detail.items.map((i) => [i.type, i.number, i.was !== null]),
    ).toEqual([
      ["flight", "AT 1235", false],
      ["stay", null, false],
      ["table", null, false],
      ["checkout", null, false],
      ["flight", "AT 1238", true],
    ]);
    const tripThreads = new Set(trip!.detail.mails.map((m) => m.threadId));
    // The bookings, the schedule change and Ana's two threads about it.
    for (const n of [14, 16, 19, 29, 78])
      expect(tripThreads).toContain(
        `thread-0000000000000d${String(n).padStart(2, "0")}`,
      );
    expect(trip!.detail.news?.text).toBe("Return flight moved to 19:40");
  },
);

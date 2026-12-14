import { describe, expect, test } from "bun:test";
import { groupParcels, type MailFact } from "../../core";
import { parcelMails, shownParcels, type ParcelSource } from "./parcels";

const NOW = new Date("2026-12-09T10:00:00.000Z");
const DAY = 86_400_000;
const NONE: ReadonlySet<string> = new Set();

function source(
  messageId: string,
  fact: Partial<Extract<MailFact, { kind: "delivery" }>>,
  opts: { mailboxes?: string[] | null; daysAgo?: number } = {},
): ParcelSource {
  const date = new Date(NOW.getTime() - (opts.daysAgo ?? 1) * DAY);
  const mailboxes =
    opts.mailboxes === undefined ? ["role:inbox"] : opts.mailboxes;
  return {
    messageId,
    threadId: `t-${messageId}`,
    fact: { kind: "delivery", item: "Keyboard", step: 2, ...fact },
    links: [],
    sortedAt: date,
    senderKey: "from:ship@amazon.example",
    thread:
      mailboxes === null
        ? null
        : {
            subject: "Your order",
            messages: [
              {
                id: messageId,
                date: date.toISOString(),
                mailboxes,
                from: { name: "Amazon", address: "ship@amazon.example" },
              },
            ],
          },
  };
}

describe("parcelMails", () => {
  test("leaves out Spam and Trash and a message gone from its cached thread", () => {
    const gone: ParcelSource = {
      ...source("gone", {}),
      thread: { subject: "Gone", messages: [] },
    };
    const mails = parcelMails(
      [
        source("ok", {}),
        source("spam", {}, { mailboxes: ["role:spam"] }),
        gone,
      ],
      NONE,
    );
    expect(mails.map((m) => m.messageId)).toEqual(["ok"]);
    expect(mails[0]!.from).toBe("Amazon");
  });

  test("an evicted thread keeps the sort's time and no sender", () => {
    const [m] = parcelMails([source("evicted", {}, { mailboxes: null })], NONE);
    expect(m!.from).toBeNull();
    expect(m!.sentAt.getTime()).toBe(NOW.getTime() - DAY);
    expect(m!.subject).toBeNull();
  });

  test("an impostor's mail is suspicious until the user trusts its sender key", () => {
    const fake = source("fake", { impostor: true });
    const [untrusted] = parcelMails([fake], NONE);
    expect(untrusted!.suspicious).toBe(true);
    expect(untrusted!.subject).toBe("Your order");
    expect(untrusted!.address).toBe("ship@amazon.example");
    const [trusted] = parcelMails(
      [fake],
      new Set(["from:ship@amazon.example"]),
    );
    expect(trusted!.suspicious).toBe(false);
    const [other] = parcelMails([source("ok", {})], NONE);
    expect(other!.suspicious).toBe(false);
  });
});

describe("shownParcels", () => {
  test("a parcel is Done by any of its keys, and its later mails keep it so", () => {
    const parcels = groupParcels(
      parcelMails(
        [
          source("a", { tracking: "TBA318842210000" }),
          source("b", { tracking: "TBA318842210000", step: 4 }),
        ],
        NONE,
      ),
    );
    expect(shownParcels(parcels, new Set(), NOW).map((p) => p.done)).toEqual([
      false,
    ]);
    expect(
      shownParcels(parcels, new Set(["m:a"]), NOW).map((p) => p.done),
    ).toEqual([true]);
    expect(
      shownParcels(parcels, new Set(["t:TBA318842210000"]), NOW).map(
        (p) => p.done,
      ),
    ).toEqual([true]);
  });

  test("a Done parcel leaves after 30 days, any other (delivered too) after 90", () => {
    const delivered = groupParcels(
      parcelMails([source("d", { step: 4 }, { daysAgo: 31 })], NONE),
    );
    expect(shownParcels(delivered, new Set(["m:d"]), NOW)).toHaveLength(0);
    expect(shownParcels(delivered, new Set(), NOW)).toHaveLength(1);
    const old = groupParcels(
      parcelMails([source("o", { step: 2 }, { daysAgo: 91 })], NONE),
    );
    expect(shownParcels(old, new Set(), NOW)).toHaveLength(0);
  });
});

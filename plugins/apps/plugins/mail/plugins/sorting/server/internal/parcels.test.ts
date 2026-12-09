import { describe, expect, test } from "bun:test";
import { groupParcels, type MailFact } from "../../core";
import { parcelMails, shownParcels, type ParcelSource } from "./parcels";

const NOW = new Date("2026-12-09T10:00:00.000Z");
const DAY = 86_400_000;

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
    thread:
      mailboxes === null
        ? null
        : {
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
      thread: { messages: [] },
    };
    const mails = parcelMails([
      source("ok", {}),
      source("spam", {}, { mailboxes: ["role:spam"] }),
      gone,
    ]);
    expect(mails.map((m) => m.messageId)).toEqual(["ok"]);
    expect(mails[0]!.from).toBe("Amazon");
  });

  test("an evicted thread keeps the sort's time and no sender", () => {
    const [m] = parcelMails([source("evicted", {}, { mailboxes: null })]);
    expect(m!.from).toBeNull();
    expect(m!.sentAt.getTime()).toBe(NOW.getTime() - DAY);
  });
});

describe("shownParcels", () => {
  test("a cleared parcel is never shown, by any of its keys", () => {
    const parcels = groupParcels(
      parcelMails([
        source("a", { tracking: "TBA318842210000" }),
        source("b", { tracking: "TBA318842210000", step: 4 }),
      ]),
    );
    expect(shownParcels(parcels, new Set(), NOW)).toHaveLength(1);
    expect(shownParcels(parcels, new Set(["m:a"]), NOW)).toHaveLength(0);
    expect(
      shownParcels(parcels, new Set(["t:TBA318842210000"]), NOW),
    ).toHaveLength(0);
  });

  test("a delivered parcel leaves after 30 days, one in progress after 90", () => {
    const delivered = groupParcels(
      parcelMails([source("d", { step: 4 }, { daysAgo: 31 })]),
    );
    const moving = groupParcels(
      parcelMails([source("m", { step: 2 }, { daysAgo: 31 })]),
    );
    expect(shownParcels(delivered, new Set(), NOW)).toHaveLength(0);
    expect(shownParcels(moving, new Set(), NOW)).toHaveLength(1);
  });
});

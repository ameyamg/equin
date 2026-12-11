import { describe, expect, test } from "bun:test";
import {
  createDateFormatter,
  DEFAULT_DATE_FORMAT_PREFS,
} from "@plugins/fields/plugins/date/plugins/format/core/testing";
import type {
  MailTripRow,
  TripItem,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  itemNote,
  itemSub,
  itemTime,
  itemWas,
  tripColor,
  tripCountdown,
  tripDays,
  tripRange,
  tripSection,
  tripSub,
} from "./trip-line";

const fmt = createDateFormatter({
  ...DEFAULT_DATE_FORMAT_PREFS,
  clock: "h23",
  dateOrder: "dmy",
});
const NOW = new Date(2026, 10, 30, 10, 0); // Mon 30 Nov 2026
const at = (d: number, h = 0, m = 0) =>
  new Date(2026, 11, d, h, m).toISOString();

function item(over: Partial<TripItem>): TripItem {
  return {
    key: "k",
    type: "flight",
    title: "Paris Orly → Lisbon",
    at: at(11, 7, 10),
    allDay: false,
    endsAt: null,
    from: null,
    to: null,
    place: null,
    number: null,
    reference: null,
    was: null,
    changedAt: null,
    changedBy: null,
    note: null,
    messageId: "m1",
    threadId: "t1",
    ...over,
  };
}

function trip(startsAt: Date, endsAt: Date, nights = 4): MailTripRow {
  return {
    id: "t:m1",
    name: "Lisbon",
    startsAt,
    endsAt,
    lastAt: NOW,
    detail: { icon: "flight", nights, items: [], mails: [], news: null },
  };
}

describe("trip card", () => {
  test("its dates write one month once, and its nights", () => {
    const t = trip(
      new Date(2026, 11, 11, 7, 10),
      new Date(2026, 11, 15, 21, 45),
    );
    expect(tripRange(t.startsAt, t.endsAt, NOW, fmt)).toBe(
      "Fri 11 – Tue 15 Dec",
    );
    expect(tripSub(t, NOW, fmt)).toBe("Fri 11 – Tue 15 Dec · 4 nights");
    expect(
      tripRange(new Date(2026, 10, 30), new Date(2026, 11, 3), NOW, fmt),
    ).toBe("Mon 30 Nov – Thu 3 Dec");
    expect(tripSub(trip(NOW, NOW, 1), NOW, fmt)).toBe("Mon 30 Nov · 1 night");
  });

  test("how far off: In N days, Tomorrow, Now, weeks", () => {
    const end = new Date(2027, 0, 1);
    expect(tripCountdown(trip(new Date(2026, 11, 11, 7), end), NOW)).toBe(
      "In 11 days",
    );
    expect(tripCountdown(trip(new Date(2026, 11, 1, 7), end), NOW)).toBe(
      "Tomorrow",
    );
    expect(tripCountdown(trip(new Date(2026, 10, 30, 8), end), NOW)).toBe(
      "Now",
    );
    expect(tripCountdown(trip(new Date(2026, 10, 30, 20), end), NOW)).toBe(
      "Today",
    );
    expect(tripCountdown(trip(new Date(2027, 0, 14), end), NOW)).toBe(
      "In 6 weeks",
    );
    expect(tripSection(trip(new Date(2026, 10, 29), end), NOW)).toBe("now");
    expect(tripSection(trip(new Date(2026, 11, 11), end), NOW)).toBe("up");
  });

  test("its colour is a categorical token, the same for an id", () => {
    expect(tripColor("t:abc")).toMatch(/^var\(--categorical-[1-9]\)$/);
    expect(tripColor("t:abc")).toBe(tripColor("t:abc"));
  });
});

describe("itinerary", () => {
  test("items gather by day, in order", () => {
    const days = tripDays([
      item({ key: "a", at: at(11, 7, 10) }),
      item({ key: "b", at: at(11, 15) }),
      item({ key: "c", at: at(15, 18, 20) }),
    ]);
    expect(
      days.map((d) => [d.day.getDate(), d.items.map((i) => i.key)]),
    ).toEqual([
      [11, ["a", "b"]],
      [15, ["c"]],
    ]);
  });

  test("a leg's line: its number, when it lands, where", () => {
    const leg = item({
      number: "TP 441",
      endsAt: at(11, 8, 45),
      place: "Orly 1",
    });
    expect(itemTime(leg, fmt)).toBe("07:10");
    expect(itemSub(leg, fmt)).toBe("TP 441 · lands 08:45 · Orly 1");
    expect(
      itemSub(
        item({ type: "train", number: "TGV 6713", endsAt: at(11, 10, 34) }),
        fmt,
      ),
    ).toBe("TGV 6713 · arrives 10:34");
  });

  test("a stay's line: its check-in and nights; a check-out's deadline", () => {
    expect(
      itemSub(
        item({
          type: "stay",
          at: at(11, 15),
          endsAt: at(14, 11),
          place: "Rua da Emenda 84, Chiado",
        }),
        fmt,
      ),
    ).toBe("Check-in from 15:00 · 3 nights · Rua da Emenda 84, Chiado");
    expect(itemSub(item({ type: "checkout", at: at(14, 11) }), fmt)).toBe(
      "By 11:00",
    );
    expect(itemTime(item({ type: "stay", allDay: true }), fmt)).toBe("");
  });

  test("a moved item: the old time struck out, by how much and who told", () => {
    const moved = item({
      at: at(15, 18, 20),
      was: at(15, 17, 35),
      changedAt: new Date(2026, 10, 30, 8, 12).toISOString(),
      changedBy: "TAP",
    });
    expect(itemWas(moved, fmt)).toBe("17:35");
    expect(itemNote(moved, NOW, fmt)).toEqual({
      text: "Moved by 45 min · TAP told you today",
      warn: true,
    });
    expect(
      itemNote(item({ at: at(15, 16), was: at(15, 17, 30) }), NOW, fmt),
    ).toEqual({ text: "Moved 1 h 30 min earlier", warn: true });
    expect(itemNote(item({ note: "Seats 14A, 14B" }), NOW, fmt)).toEqual({
      text: "Seats 14A, 14B",
      warn: false,
    });
    expect(itemNote(item({}), NOW, fmt)).toBeNull();
  });
});

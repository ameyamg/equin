import { describe, expect, test } from "bun:test";
import {
  calendarEntryOf,
  calendarInsertOf,
  gmailMessageLink,
  googleCalendarUrlOf,
} from "./calendar";

function paramsOf(url: string): URLSearchParams {
  const u = new URL(url);
  expect(u.origin + u.pathname).toBe(
    "https://calendar.google.com/calendar/render",
  );
  return u.searchParams;
}

describe("calendarEntryOf / googleCalendarUrlOf", () => {
  test("a timed invitation: its start, an hour by default, its place", () => {
    const e = calendarEntryOf({
      kind: "event",
      title: "Salsa, Club & co",
      startsAt: "2026-12-05T18:30:00.000Z",
      allDay: false,
      place: "Rue 1",
    })!;
    const p = paramsOf(googleCalendarUrlOf(e, null));
    expect(p.get("action")).toBe("TEMPLATE");
    expect(p.get("text")).toBe("Salsa, Club & co");
    expect(p.get("dates")).toBe("20261205T183000Z/20261205T193000Z");
    expect(p.get("location")).toBe("Rue 1");
  });

  test("a whole-day booking ends the day after its last", () => {
    const e = calendarEntryOf({
      kind: "booking",
      title: "Chalet",
      startsAt: new Date(2026, 0, 14).toISOString(),
      endsAt: new Date(2026, 0, 17).toISOString(),
      allDay: true,
    })!;
    const p = paramsOf(googleCalendarUrlOf(e, null));
    expect(p.get("dates")).toBe("20260114/20260118");
    expect(p.has("location")).toBe(false);
  });

  test("a deadline is an hour at its due time; other facts add nothing", () => {
    const e = calendarEntryOf({
      kind: "deadline",
      title: "Sign",
      dueAt: "2026-12-08T17:00:00.000Z",
    })!;
    expect(paramsOf(googleCalendarUrlOf(e, null)).get("dates")).toBe(
      "20261208T170000Z/20261208T180000Z",
    );
    expect(
      calendarEntryOf({
        kind: "receipt",
        amount: { amount: 1, currency: "EUR" },
      }),
    ).toBeNull();
  });
});

describe("the email linked from the event", () => {
  const GMAIL =
    "https://mail.google.com/mail/#search/rfc822msgid:abc%40mail.example.com";

  test("gmailMessageLink strips the angle brackets; no id is no link", () => {
    expect(gmailMessageLink("<abc@mail.example.com>")).toBe(GMAIL);
    expect(gmailMessageLink("abc@mail.example.com")).toBe(GMAIL);
    expect(gmailMessageLink(null)).toBeNull();
    expect(gmailMessageLink(" <> ")).toBeNull();
  });

  const e = calendarEntryOf({
    kind: "event",
    title: "Tout le bleu du ciel",
    startsAt: "2026-12-11T18:00:00.000Z",
    allDay: false,
    place: "Théâtre",
  })!;

  test("the prefilled page carries the Gmail link in its description", () => {
    expect(paramsOf(googleCalendarUrlOf(e, GMAIL)).get("details")).toBe(
      `The email: ${GMAIL}`,
    );
  });

  test("the API event carries the thread as its source and the Gmail link", () => {
    expect(
      calendarInsertOf(e, {
        gmailLink: GMAIL,
        threadUrl: "http://equin.localhost:8700/mail/thread/t1",
      }),
    ).toEqual({
      title: "Tout le bleu du ciel",
      span: {
        kind: "instants",
        start: new Date("2026-12-11T18:00:00.000Z"),
        end: new Date("2026-12-11T19:00:00.000Z"),
      },
      location: "Théâtre",
      details: `The email: ${GMAIL}`,
      source: {
        title: "Tout le bleu du ciel — equin Mail",
        url: "http://equin.localhost:8700/mail/thread/t1",
      },
    });
  });
});

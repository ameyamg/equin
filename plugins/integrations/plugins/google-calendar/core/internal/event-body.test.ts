import { describe, expect, test } from "bun:test";
import { googleCalendarEventBody } from "./event-body";

describe("googleCalendarEventBody", () => {
  test("instants are written as UTC date-times", () => {
    expect(
      googleCalendarEventBody({
        title: "Show",
        span: {
          kind: "instants",
          start: new Date("2026-12-11T18:00:00Z"),
          end: new Date("2026-12-11T19:00:00Z"),
        },
        location: "Paris",
        details: "From the mail",
        source: { title: "Show — equin Mail", url: "http://x.localhost/mail" },
      }),
    ).toEqual({
      summary: "Show",
      start: { dateTime: "2026-12-11T18:00:00.000Z" },
      end: { dateTime: "2026-12-11T19:00:00.000Z" },
      location: "Paris",
      description: "From the mail",
      source: { title: "Show — equin Mail", url: "http://x.localhost/mail" },
    });
  });

  test("whole days are dates, the end exclusive as given", () => {
    expect(
      googleCalendarEventBody({
        title: "Off",
        span: {
          kind: "days",
          start: { year: 2026, month: 1, day: 4 },
          end: { year: 2026, month: 1, day: 5 },
        },
      }),
    ).toEqual({
      summary: "Off",
      start: { date: "2026-01-04" },
      end: { date: "2026-01-05" },
    });
  });
});

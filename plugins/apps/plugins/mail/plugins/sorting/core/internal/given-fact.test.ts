import { expect, test } from "bun:test";
import { factOfGiven, journeyOfGiven } from "./fact";

test("a given fact's times land on the days after the message's own day, in the zone", () => {
  // 23:30 in Paris on 1 Dec is 22:30 UTC: the message's day is Paris's.
  const message = new Date("2026-12-01T22:30:00Z");
  expect(
    factOfGiven(
      {
        kind: "booking",
        title: "Casa do Beco",
        startsAt: { days: 10, time: "13:00" },
        endsAt: { days: 14 },
        allDay: false,
        balanceDue: {
          amount: { amount: 392, currency: "EUR" },
          dueAt: { days: 10 },
        },
      },
      message,
      "Europe/Paris",
    ),
  ).toEqual({
    kind: "booking",
    title: "Casa do Beco",
    startsAt: "2026-12-11T12:00:00.000Z",
    endsAt: "2026-12-14T23:00:00.000Z",
    allDay: false,
    balanceDue: {
      amount: { amount: 392, currency: "EUR" },
      dueAt: "2026-12-10T23:00:00.000Z",
    },
  });
});

test("a fact without times is kept as given", () => {
  expect(
    factOfGiven(
      { kind: "receipt", amount: { amount: 10.9, currency: "EUR" } },
      new Date("2026-12-01T10:00:00Z"),
      "UTC",
    ),
  ).toEqual({ kind: "receipt", amount: { amount: 10.9, currency: "EUR" } });
});

test("a given booking's travel fields, its moved start and its parts' times land on their days", () => {
  const message = new Date("2026-12-01T10:00:00Z");
  expect(
    factOfGiven(
      {
        kind: "booking",
        title: "Paris → Lisbon",
        type: "flight",
        number: "TP 433",
        reference: "K7QX2M",
        from: "Paris",
        to: "Lisbon",
        startsAt: { days: 10, time: "09:00" },
        previousStartsAt: { days: 10, time: "08:00" },
        allDay: false,
        parts: [
          {
            type: "flight",
            title: "Lisbon → Paris",
            from: "Lisbon",
            to: "Paris",
            startsAt: { days: 14, time: "18:20" },
          },
        ],
      },
      message,
      "UTC",
    ),
  ).toEqual({
    kind: "booking",
    title: "Paris → Lisbon",
    type: "flight",
    number: "TP 433",
    reference: "K7QX2M",
    from: "Paris",
    to: "Lisbon",
    startsAt: "2026-12-11T09:00:00.000Z",
    previousStartsAt: "2026-12-11T08:00:00.000Z",
    allDay: false,
    parts: [
      {
        type: "flight",
        title: "Lisbon → Paris",
        from: "Lisbon",
        to: "Paris",
        startsAt: "2026-12-15T18:20:00.000Z",
      },
    ],
  });
});

test("a given journey's days land after the message's day, in the zone", () => {
  expect(
    journeyOfGiven(
      { place: "Lisbon", startsOn: { days: 10 }, endsOn: { days: 14 } },
      new Date("2026-12-01T23:30:00Z"),
      "Europe/Paris",
    ),
  ).toEqual({ place: "Lisbon", startsOn: "2026-12-12", endsOn: "2026-12-16" });
});

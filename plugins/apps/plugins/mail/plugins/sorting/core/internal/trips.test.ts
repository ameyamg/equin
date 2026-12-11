import { describe, expect, test } from "bun:test";
import {
  groupTrips,
  isTripId,
  threadTrips,
  type MailBookingFact,
  type TripMail,
} from "./trips";
import type { MailJourney } from "./fact";

const ZONE = "UTC";

let n = 0;
function mail(
  over: Partial<Omit<TripMail, "sentAt">> & { sentAt: string },
): TripMail {
  n += 1;
  return {
    messageId: `m${n}`,
    threadId: `th${n}`,
    from: "TAP",
    fact: null,
    journey: null,
    ...over,
    sentAt: new Date(over.sentAt),
  };
}

function booking(
  over: Partial<MailBookingFact> & Pick<MailBookingFact, "startsAt">,
): MailBookingFact {
  return {
    kind: "booking",
    title: "Booking",
    allDay: false,
    type: "flight",
    ...over,
  };
}

const flightOut = booking({
  title: "Paris → Lisbon",
  type: "flight",
  number: "TP 433",
  reference: "K7QX2M",
  from: "Paris",
  to: "Lisbon",
  startsAt: "2027-01-10T08:00:00.000Z",
  endsAt: "2027-01-10T09:45:00.000Z",
});
const flightBack = booking({
  title: "Lisbon → Paris",
  type: "flight",
  number: "TP 446",
  reference: "Q9RR3T",
  from: "Lisbon",
  to: "Paris",
  startsAt: "2027-01-14T17:30:00.000Z",
  endsAt: "2027-01-14T21:00:00.000Z",
});

describe("groupTrips", () => {
  test("a round trip in one mail, through its parts", () => {
    const m = mail({
      sentAt: "2026-12-01T10:00:00.000Z",
      fact: {
        ...flightOut,
        parts: [
          {
            type: "flight",
            title: "Lisbon → Paris",
            number: "TP 446",
            from: "Lisbon",
            to: "Paris",
            startsAt: "2027-01-14T17:30:00.000Z",
          },
        ],
      },
    });
    const [trip, ...rest] = groupTrips([m], ZONE);
    expect(rest).toEqual([]);
    expect(trip!.id).toBe(`t:${m.messageId}`);
    expect(isTripId(trip!.id)).toBe(true);
    expect(trip!.name).toBe("Lisbon");
    expect(trip!.detail.icon).toBe("flight");
    expect(trip!.detail.items.map((i) => i.number)).toEqual([
      "TP 433",
      "TP 446",
    ]);
    expect(trip!.startsAt.toISOString()).toBe("2027-01-10T08:00:00.000Z");
    expect(trip!.endsAt.toISOString()).toBe("2027-01-14T17:30:00.000Z");
  });

  test("outbound and return in two mails join by the city chain", () => {
    const out = mail({ sentAt: "2026-12-01T10:00:00.000Z", fact: flightOut });
    const back = mail({ sentAt: "2026-12-02T10:00:00.000Z", fact: flightBack });
    const trips = groupTrips([out, back], ZONE);
    expect(trips).toHaveLength(1);
    expect(trips[0]!.id).toBe(`t:${out.messageId}`);
    expect(trips[0]!.detail.nights).toBe(4);
    expect(trips[0]!.detail.mails.map((m) => m.messageId)).toEqual([
      out.messageId,
      back.messageId,
    ]);
  });

  test("a leg back more than 30 days later is another trip", () => {
    const out = mail({ sentAt: "2026-12-01T10:00:00.000Z", fact: flightOut });
    const late = mail({
      sentAt: "2026-12-02T10:00:00.000Z",
      fact: {
        ...flightBack,
        reference: "ZZZ999",
        startsAt: "2027-03-01T17:30:00.000Z",
        endsAt: "2027-03-01T21:00:00.000Z",
      },
    });
    expect(groupTrips([out, late], ZONE)).toHaveLength(2);
  });

  test("a stay and flights join by overlap; the stay names the trip and adds a check-out", () => {
    const stay = mail({
      sentAt: "2026-12-03T10:00:00.000Z",
      from: "Booking.com",
      fact: booking({
        title: "Casa do Bairro",
        type: "stay",
        city: "Lisboa",
        reference: "4021-881",
        startsAt: "2027-01-10T15:00:00.000Z",
        endsAt: "2027-01-14T11:00:00.000Z",
      }),
    });
    const out = mail({
      sentAt: "2026-12-01T10:00:00.000Z",
      fact: { ...flightOut, to: "Porto" },
    });
    const trips = groupTrips([stay, out], ZONE);
    expect(trips).toHaveLength(1);
    const trip = trips[0]!;
    expect(trip.name).toBe("Lisboa");
    expect(trip.detail.items.map((i) => i.type)).toEqual([
      "flight",
      "stay",
      "checkout",
    ]);
    const checkout = trip.detail.items[2]!;
    expect(checkout.at).toBe("2027-01-14T11:00:00.000Z");
    expect(checkout.messageId).toBe(stay.messageId);
  });

  test("a table inside the span joins; one in another city does not", () => {
    const out = mail({ sentAt: "2026-12-01T10:00:00.000Z", fact: flightOut });
    const back = mail({ sentAt: "2026-12-01T11:00:00.000Z", fact: flightBack });
    const fado = mail({
      sentAt: "2026-12-05T10:00:00.000Z",
      fact: booking({
        title: "Clube de Fado",
        type: "table",
        city: "Lisbon",
        startsAt: "2027-01-12T20:00:00.000Z",
      }),
    });
    const paris = mail({
      sentAt: "2026-12-05T11:00:00.000Z",
      fact: booking({
        title: "Le Comptoir",
        type: "table",
        city: "Paris",
        startsAt: "2027-01-12T20:00:00.000Z",
      }),
    });
    const trips = groupTrips([out, back, fado, paris], ZONE);
    expect(trips).toHaveLength(1);
    const titles = trips[0]!.detail.items.map((i) => i.title);
    expect(titles).toContain("Clube de Fado");
    expect(titles).not.toContain("Le Comptoir");
    expect(
      threadTrips([out, back, fado, paris], ZONE).has(paris.threadId),
    ).toBe(false);
  });

  test("a journey mail joins by its place and by its dates", () => {
    const out = mail({ sentAt: "2026-12-01T10:00:00.000Z", fact: flightOut });
    const back = mail({ sentAt: "2026-12-01T11:00:00.000Z", fact: flightBack });
    const byPlace = mail({
      sentAt: "2026-12-06T10:00:00.000Z",
      from: "Ana",
      journey: { place: "Lisbon" },
    });
    const byDates = mail({
      sentAt: "2026-12-07T10:00:00.000Z",
      from: "Ana",
      journey: {
        place: "Sintra",
        startsOn: "2027-01-13",
        endsOn: "2027-01-13",
      },
    });
    const elsewhere = mail({
      sentAt: "2026-12-07T11:00:00.000Z",
      journey: { place: "Tokyo", startsOn: "2027-05-01" } satisfies MailJourney,
    });
    const all = [out, back, byPlace, byDates, elsewhere];
    const trips = groupTrips(all, ZONE);
    expect(trips).toHaveLength(1);
    const ids = trips[0]!.detail.mails.map((m) => m.messageId);
    expect(ids).toContain(byPlace.messageId);
    expect(ids).toContain(byDates.messageId);
    expect(ids).not.toContain(elsewhere.messageId);
    const threads = threadTrips(all, ZONE);
    expect(threads.get(byPlace.threadId)).toBe(trips[0]!.id);
    expect(threads.get(byDates.threadId)).toBe(trips[0]!.id);
    expect(threads.has(elsewhere.threadId)).toBe(false);
  });

  test("a journey's days widen the trip, and its place names it before a leg's", () => {
    const out = mail({ sentAt: "2026-12-01T10:00:00.000Z", fact: flightOut });
    const ana = mail({
      sentAt: "2026-12-02T10:00:00.000Z",
      from: "Ana",
      journey: {
        place: "Lisbon",
        startsOn: "2027-01-10",
        endsOn: "2027-01-16",
      },
    });
    const [trip] = groupTrips([out, ana], ZONE);
    expect(trip!.endsAt.toISOString()).toBe("2027-01-16T23:59:59.999Z");
  });

  test("a schedule change makes `was` and the trip's news", () => {
    const out = mail({ sentAt: "2026-12-01T10:00:00.000Z", fact: flightOut });
    const back = mail({ sentAt: "2026-12-01T11:00:00.000Z", fact: flightBack });
    const moved = mail({
      sentAt: "2026-12-20T09:00:00.000Z",
      from: "TAP Air Portugal",
      fact: {
        ...flightBack,
        startsAt: "2027-01-14T18:20:00.000Z",
        endsAt: "2027-01-14T21:50:00.000Z",
        previousStartsAt: "2027-01-14T17:30:00.000Z",
      },
    });
    const [trip] = groupTrips([out, back, moved], ZONE);
    const item = trip!.detail.items.find((i) => i.number === "TP 446")!;
    expect(item.at).toBe("2027-01-14T18:20:00.000Z");
    expect(item.was).toBe("2027-01-14T17:30:00.000Z");
    expect(item.changedAt).toBe("2026-12-20T09:00:00.000Z");
    expect(item.changedBy).toBe("TAP Air Portugal");
    expect(item.messageId).toBe(moved.messageId);
    expect(
      trip!.detail.items.filter((i) => i.number === "TP 446"),
    ).toHaveLength(1);
    expect(trip!.detail.news).toEqual({
      text: "Return flight moved to 18:20",
      at: "2026-12-20T09:00:00.000Z",
      from: "TAP Air Portugal",
      threadId: moved.threadId,
    });
  });

  test("a newer mail with another time is a change even when it does not say so", () => {
    const back = mail({ sentAt: "2026-12-01T11:00:00.000Z", fact: flightBack });
    const later = mail({
      sentAt: "2026-12-21T09:00:00.000Z",
      fact: { ...flightBack, startsAt: "2027-01-15T07:00:00.000Z" },
    });
    const [trip] = groupTrips([back, later], ZONE);
    const item = trip!.detail.items[0]!;
    expect(item.was).toBe("2027-01-14T17:30:00.000Z");
    expect(trip!.detail.news!.text).toBe("Flight moved to 15 Jan, 07:00");
  });

  test("a lone concert booking is no trip", () => {
    const concert = mail({
      sentAt: "2026-12-01T10:00:00.000Z",
      fact: booking({
        title: "Concert",
        type: "activity",
        city: "Paris",
        startsAt: "2027-02-01T20:00:00.000Z",
      }),
    });
    expect(groupTrips([concert], ZONE)).toEqual([]);
    expect(threadTrips([concert], ZONE).size).toBe(0);
  });

  test("a booking stored before trips (no type) is no trip's", () => {
    const { type: _type, ...untyped } = flightOut;
    const old = mail({ sentAt: "2026-12-01T10:00:00.000Z", fact: untyped });
    expect(groupTrips([old], ZONE)).toEqual([]);
  });
});

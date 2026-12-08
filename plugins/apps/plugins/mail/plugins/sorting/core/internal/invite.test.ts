import { describe, expect, test } from "bun:test";
import {
  dkimAligned,
  inviteFacts,
  inviteOfIcs,
  isCalendarAttachment,
  mergeInviteFact,
  type MailInviteFact,
  type MailInviteRow,
} from "./invite";

const crlf = (lines: string[]) => lines.join("\r\n") + "\r\n";

/** The shape of Cal.com's Invitation.ics (thread 1a241fefefc5d7b3). */
const CAL_COM = (
  extra: { method?: string; seq?: number; start?: string } = {},
) =>
  crlf([
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Cal.com Inc.//Cal.com Event//EN",
    `METHOD:${extra.method ?? "REQUEST"}`,
    "BEGIN:VEVENT",
    "UID:aB3dE5fG7hI9@Cal.com",
    `SEQUENCE:${extra.seq ?? 0}`,
    "DTSTAMP:20261204T165900Z",
    extra.start ?? "DTSTART:20261208T110000Z",
    "DTEND:20261208T113000Z",
    "SUMMARY:Intro call between Felix and Etienne",
    "LOCATION:https://app.cal.com/video/xyz",
    'ORGANIZER;CN="Felix De Breucker":mailto:felix@example.com',
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ]);

const read = (text: string, zone = "Europe/Paris") => {
  const r = inviteOfIcs(text, zone);
  if (!r.ok) throw new Error(r.reason);
  return r.invite;
};

describe("inviteOfIcs", () => {
  test("Cal.com's booking: start, end, title, organizer; a video link is no place", () => {
    expect(read(CAL_COM())).toEqual({
      uid: "aB3dE5fG7hI9@Cal.com",
      sequence: 0,
      cancelled: false,
      fact: {
        kind: "event",
        title: "Intro call between Felix and Etienne",
        startsAt: "2026-12-08T11:00:00.000Z",
        endsAt: "2026-12-08T11:30:00.000Z",
        allDay: false,
        organizer: "Felix De Breucker",
      },
    });
  });

  test("a TZID start resolves in its zone", () => {
    const i = read(
      CAL_COM({ start: "DTSTART;TZID=Europe/Paris:20261208T120000" }),
      "America/New_York",
    );
    expect(i.fact?.startsAt).toBe("2026-12-08T11:00:00.000Z");
  });

  test("METHOD:CANCEL is a cancellation with no fact", () => {
    expect(read(CAL_COM({ method: "CANCEL", seq: 1 }))).toMatchObject({
      cancelled: true,
      fact: null,
      sequence: 1,
    });
  });

  test("a repeating series or one occurrence's change is left to the model; a floating time in a clock change's gap is carried past it", () => {
    const one = (lines: string[]) =>
      inviteOfIcs(
        crlf([
          "BEGIN:VCALENDAR",
          "BEGIN:VEVENT",
          "UID:x",
          ...lines,
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
        "Europe/Paris",
      ).ok;
    expect(one(["DTSTART:20261208T110000Z", "RRULE:FREQ=WEEKLY"])).toBe(false);
    expect(
      one(["DTSTART:20261208T110000Z", "RECURRENCE-ID:20261208T110000Z"]),
    ).toBe(false);
    // 2027-03-28 02:30 does not exist in Paris (clocks go 02:00 → 03:00):
    // carried past the gap, as packages/wall-clock reads it (03:30 CEST).
    const gap = inviteOfIcs(
      crlf([
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "UID:x",
        "DTSTART:20270328T023000",
        "END:VEVENT",
        "END:VCALENDAR",
      ]),
      "Europe/Paris",
    );
    expect(gap.ok && gap.invite.fact?.startsAt).toBe(
      "2027-03-28T01:30:00.000Z",
    );
  });

  test("a REPLY, an unknown zone or a non-calendar is not read", () => {
    expect(inviteOfIcs(CAL_COM({ method: "REPLY" }), "UTC").ok).toBe(false);
    expect(
      inviteOfIcs(
        CAL_COM({
          start: "DTSTART;TZID=Nowhere Standard Time:20261208T120000",
        }),
        "UTC",
      ).ok,
    ).toBe(false);
    expect(inviteOfIcs("hello", "UTC").ok).toBe(false);
  });

  test("an all-day event: its exclusive end is the last day; one day has no end", () => {
    const allDay = (end: string) =>
      read(
        crlf([
          "BEGIN:VCALENDAR",
          "BEGIN:VEVENT",
          "UID:x",
          "DTSTART;VALUE=DATE:20261210",
          `DTEND;VALUE=DATE:${end}`,
          "SUMMARY:Offsite",
          "LOCATION:Lyon",
          "END:VEVENT",
          "END:VCALENDAR",
        ]),
      ).fact;
    expect(allDay("20261211")).toEqual({
      kind: "event",
      title: "Offsite",
      startsAt: "2026-12-09T23:00:00.000Z",
      allDay: true,
      place: "Lyon",
    });
    expect(allDay("20261213")?.endsAt).toBe("2026-12-11T23:00:00.000Z");
  });
});

describe("inviteFacts", () => {
  const fact = (title: string): MailInviteFact => ({
    kind: "event",
    title,
    startsAt: "2026-12-08T11:00:00.000Z",
    allDay: false,
  });
  const row = (
    messageId: string,
    o: Partial<MailInviteRow> = {},
  ): MailInviteRow => ({
    messageId,
    senderDomain: "cal.com",
    uid: "u",
    sequence: 0,
    cancelled: false,
    fact: fact(messageId),
    sentAt: new Date(`2026-12-0${messageId.length}T00:00:00Z`),
    ...o,
  });

  test("a later SEQUENCE moves the fact to its message", () => {
    const out = inviteFacts([row("a"), row("bb", { sequence: 1 })]);
    expect(out.get("a")).toBeNull();
    expect(out.get("bb")?.title).toBe("bb");
  });

  test("the newest message wins a tie", () => {
    const out = inviteFacts([row("bb"), row("a")]);
    expect(out.get("bb")?.title).toBe("bb");
    expect(out.get("a")).toBeNull();
  });

  test("a cancellation of the same or a later revision clears every message", () => {
    const out = inviteFacts([
      row("a", { sequence: 1 }),
      row("bb", { sequence: 1, cancelled: true, fact: null }),
    ]);
    expect([...out.values()]).toEqual([null, null]);
  });

  test("another sender's cancellation of the same UID cancels nothing", () => {
    const out = inviteFacts([
      row("a"),
      row("bb", {
        senderDomain: "evil.example",
        sequence: 5,
        cancelled: true,
        fact: null,
      }),
    ]);
    expect(out.get("a")?.title).toBe("a");
  });

  test("an older cancellation does not cancel a later invite; events apart stay apart", () => {
    const out = inviteFacts([
      row("a", { cancelled: true, fact: null }),
      row("bb", { sequence: 2 }),
      row("ccc", { uid: null }),
    ]);
    expect(out.get("bb")?.title).toBe("bb");
    expect(out.get("ccc")?.title).toBe("ccc");
  });
});

describe("mergeInviteFact", () => {
  const invite: MailInviteFact = {
    kind: "event",
    title: "Salsa",
    startsAt: "2026-12-08T19:30:00.000Z",
    endsAt: "2026-12-08T20:30:00.000Z",
    allDay: false,
    organizer: "Club",
  };
  test("a booking keeps its kind, balance and note, with the invite's times", () => {
    expect(
      mergeInviteFact(
        {
          kind: "booking",
          title: "Class",
          startsAt: "2026-12-01T00:00:00.000Z",
          allDay: true,
          place: "Studio",
          note: "Bring shoes",
        },
        invite,
      ),
    ).toEqual({
      kind: "booking",
      title: "Salsa",
      startsAt: "2026-12-08T19:30:00.000Z",
      endsAt: "2026-12-08T20:30:00.000Z",
      allDay: false,
      place: "Studio",
      note: "Bring shoes",
    });
  });
  test("a booking's video call is no place (a Meet URL stored by the model)", () => {
    const merged = mergeInviteFact(
      {
        kind: "booking",
        title: "Call",
        startsAt: "2026-12-01T00:00:00.000Z",
        allDay: false,
        place: "https://meet.google.com/pqu-wpvp-anf",
      },
      invite,
    );
    expect("place" in merged).toBe(false);
  });
  test("anything else gives way to the event", () => {
    expect(
      mergeInviteFact(
        { kind: "receipt", amount: { amount: 10, currency: "EUR" } },
        invite,
      ),
    ).toEqual(invite);
    expect(mergeInviteFact(null, invite)).toEqual(invite);
  });
});

test("isCalendarAttachment and dkimAligned", () => {
  expect(
    isCalendarAttachment({
      filename: "",
      mimeType: "text/calendar; method=REQUEST",
    }),
  ).toBe(true);
  expect(
    isCalendarAttachment({
      filename: "event.ics",
      mimeType: "application/octet-stream",
    }),
  ).toBe(true);
  expect(
    isCalendarAttachment({ filename: "a.pdf", mimeType: "application/pdf" }),
  ).toBe(false);
  expect(dkimAligned("hello@cal.com", ["pm.mtasv.net", "cal.com"])).toBe(true);
  expect(dkimAligned("a@mail.cal.com", ["cal.com"])).toBe(true);
  expect(dkimAligned("hello@cal.com", ["pm.mtasv.net"])).toBe(false);
  expect(dkimAligned("hello@cal.com", [])).toBe(false);
  expect(dkimAligned("x@evilcal.com", ["cal.com"])).toBe(false);
});

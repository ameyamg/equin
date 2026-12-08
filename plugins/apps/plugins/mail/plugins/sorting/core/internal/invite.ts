import {
  parseIcs,
  type IcsDate,
  type IcsEvent,
  type IcsTime,
} from "@plugins/primitives/plugins/file-viewer/plugins/calendar/core";
import {
  inPersonPlace,
  instantOfWhen,
  MailFactSchema,
  MailFactTimeError,
  type MailFact,
} from "./fact";

// A received message's calendar invite (an iCalendar attachment) read as
// its event fact — deterministically, never the model's guess: the model
// reads only the text part, and a booking tool's text often has no date
// (Cal.com: What / Who / Where, the date only in the HTML and the .ics).
// Pure: the server reads the attachment, this decides what it says.
//
// Shown in Mail only (the card, Upcoming). Nothing here ever writes to a
// calendar: invite spam is a known attack, so adding it stays the user's
// click on the card's Add to calendar.

/** An invite larger than this is not read (a real one is ~1 KB). */
export const MAIL_INVITE_BYTES_MAX = 64 * 1024;

const CALENDAR_TYPES = new Set([
  "text/calendar",
  "application/ics",
  "text/x-vcalendar",
]);

/** An attachment that is an iCalendar file: by its declared type, else its name. */
export function isCalendarAttachment(a: {
  filename: string;
  mimeType: string;
}): boolean {
  const type = a.mimeType.split(";")[0]!.trim().toLowerCase();
  return CALENDAR_TYPES.has(type) || /\.(ics|ical)$/i.test(a.filename.trim());
}

/** The domain of an address, lower-cased. */
export function addressDomain(address: string): string {
  return address
    .slice(address.lastIndexOf("@") + 1)
    .trim()
    .toLowerCase();
}

/**
 * Whether a domain that signed the message (DKIM, verified by the receiving
 * server) is aligned with its From's domain — relaxed, as DMARC reads it: the
 * same domain, or one inside the other (`mail.cal.com` signing for `cal.com`).
 * An invite from an unaligned sender is not read: its From could be anyone's.
 */
export function dkimAligned(
  fromAddress: string,
  signedBy: readonly string[],
): boolean {
  const from = addressDomain(fromAddress);
  if (!from.includes(".")) return false;
  return signedBy.some((raw) => {
    const d = raw.toLowerCase();
    return d === from || from.endsWith(`.${d}`) || d.endsWith(`.${from}`);
  });
}

export type MailInviteFact = Extract<MailFact, { kind: "event" }>;

/** What one message's invite says. */
export type MailInvite = {
  /** The event's UID: the same event across the messages that carry it. Null: none given. */
  uid: string | null;
  sequence: number;
  /** METHOD:CANCEL, or the event's STATUS:CANCELLED. */
  cancelled: boolean;
  /** Its event; null when cancelled. */
  fact: MailInviteFact | null;
};

export type MailInviteReading =
  { ok: true; invite: MailInvite } | { ok: false; reason: string };

/** iTIP methods an invite is read for: an invitation or a plain event (`ADD` adds an occurrence), a cancellation. A REPLY or COUNTER is someone's answer, not an event. */
const READ_METHODS = new Set(["REQUEST", "PUBLISH", "ADD", "CANCEL"]);

const clip = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const ymd = (d: IcsDate) => `${pad(d.year, 4)}-${pad(d.month)}-${pad(d.day)}`;

/** An invite's time as a stored instant: a whole day or a floating time in `zone`. Null: a zone the file does not pin down. */
function instantOf(t: IcsTime, zone: string): string | null {
  switch (t.kind) {
    case "instant":
      return t.at.toISOString();
    case "date":
      return instantOfWhen({ date: ymd(t.date) }, zone);
    case "floating":
      return instantOfWhen(
        {
          date: ymd(t.wall),
          time: `${pad(t.wall.hour ?? 0)}:${pad(t.wall.minute ?? 0)}`,
        },
        zone,
      );
    case "unresolved":
      return null;
  }
}

/** The day before `d` (an all-day end is exclusive; a fact's is the last day). */
function dayBefore(d: IcsDate): IcsDate {
  const x = new Date(Date.UTC(d.year, d.month - 1, d.day - 1));
  return {
    year: x.getUTCFullYear(),
    month: x.getUTCMonth() + 1,
    day: x.getUTCDate(),
  };
}

/**
 * An iCalendar file's text as the message's invite, in `zone` for a whole
 * day or a floating time. Not one (`ok: false`, the model stays the source):
 * not a calendar, an answer (REPLY) rather than an event, no event, or a
 * start in a zone the file does not pin down (a guessed hour would be wrong).
 */
export function inviteOfIcs(text: string, zone: string): MailInviteReading {
  const parsed = parseIcs(text);
  if (!parsed.ok) return { ok: false, reason: parsed.error };
  const method = parsed.calendar.method ?? "PUBLISH";
  if (!READ_METHODS.has(method))
    return { ok: false, reason: `an iTIP ${method}, not an event` };
  const events = parsed.calendar.events;
  if (events.length === 0) return { ok: false, reason: "no event in it" };
  // One event, read whole. A repeating series (its next occurrence is not
  // DTSTART) or a change to one occurrence of one (RECURRENCE-ID: its
  // cancellation cancels that day, not the series) is left to the model.
  if (events.length > 1 || events[0]!.recurrenceId !== undefined)
    return {
      ok: false,
      reason: "one occurrence of a series, or several events",
    };
  const event = events[0]!;
  if (event.recurrence !== undefined)
    return { ok: false, reason: "a repeating series" };
  const base = { uid: event.uid ?? null, sequence: event.sequence };
  if (method === "CANCEL" || event.status === "CANCELLED")
    return { ok: true, invite: { ...base, cancelled: true, fact: null } };

  try {
    return readEvent(event, base, zone);
  } catch (err) {
    // A time that is no instant (instantOfWhen refuses, never moves it).
    if (err instanceof MailFactTimeError)
      return { ok: false, reason: err.message };
    throw err;
  }
}

function readEvent(
  event: IcsEvent,
  base: { uid: string | null; sequence: number },
  zone: string,
): MailInviteReading {
  const startsAt = instantOf(event.start, zone);
  if (startsAt === null)
    return { ok: false, reason: "its start's time zone is not pinned down" };
  const allDay = event.start.kind === "date";
  let endsAt: string | null = null;
  if (event.end !== undefined) {
    if (event.start.kind === "date" && event.end.kind === "date") {
      const last = dayBefore(event.end.date);
      if (ymd(last) > ymd(event.start.date))
        endsAt = instantOf({ kind: "date", date: last }, zone);
    } else if (!allDay) {
      endsAt = instantOf(event.end, zone);
    }
  }
  const location =
    event.location === undefined ? undefined : inPersonPlace(event.location);
  const organizer = event.organizer?.name ?? event.organizer?.email;
  const fact = MailFactSchema.parse({
    kind: "event",
    title: clip(event.summary ?? "Event", 120),
    startsAt,
    ...(endsAt !== null && endsAt > startsAt ? { endsAt } : {}),
    allDay,
    // A video call is no place to go to.
    ...(location ? { place: clip(location, 160) } : {}),
    ...(organizer ? { organizer: clip(organizer, 120) } : {}),
  }) as MailInviteFact;
  return { ok: true, invite: { ...base, cancelled: false, fact } };
}

/** One stored invite, as `inviteFacts` weighs it against the others of its event. */
export type MailInviteRow = {
  messageId: string;
  /** The From's domain: only the sender of an event revises it. */
  senderDomain: string;
  uid: string | null;
  sequence: number;
  cancelled: boolean;
  fact: MailInviteFact | null;
  sentAt: Date;
};

/**
 * What each message's invite makes its fact (RFC 5546): per event (its UID
 * from one sender's domain; a message with none is its own), the latest revision wins — the highest
 * SEQUENCE, a cancellation over an invite of the same one, then the newest
 * message. A cancelled event gives no message a fact; otherwise only the
 * winner's message carries it (an update moves the card and the Upcoming
 * row to the newer message), the others none.
 */
export function inviteFacts(
  rows: readonly MailInviteRow[],
): Map<string, MailInviteFact | null> {
  const groups = new Map<string, MailInviteRow[]>();
  for (const r of rows) {
    // A UID is the event's only within its sender's domain: another sender
    // naming the same UID neither revises nor cancels it.
    const key =
      r.uid === null
        ? `message:${r.messageId}`
        : `uid:${r.senderDomain}:${r.uid}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out = new Map<string, MailInviteFact | null>();
  for (const group of groups.values()) {
    const winner = group.reduce((a, b) =>
      b.sequence !== a.sequence
        ? b.sequence > a.sequence
          ? b
          : a
        : b.cancelled !== a.cancelled
          ? b.cancelled
            ? b
            : a
          : b.sentAt.getTime() >= a.sentAt.getTime()
            ? b
            : a,
    );
    for (const r of group)
      out.set(r.messageId, r === winner && !r.cancelled ? r.fact : null);
  }
  return out;
}

/**
 * The message's fact once its invite is read over `base` (what it had: the
 * model's answer, or an earlier invite's): the invite's title, times, place
 * and organizer. A booking stays a booking (one's own reservation, its
 * balance and note kept) with the invite's title, times and place; any
 * other fact gives way to the event.
 */
export function mergeInviteFact(
  base: MailFact | null,
  invite: MailInviteFact,
): MailFact {
  if (base?.kind !== "booking") return invite;
  const { endsAt: _end, place: _place, ...rest } = base;
  // A place stored before `inPersonPlace` (a Meet URL) is dropped here too.
  const place =
    invite.place ??
    (base.place === undefined ? undefined : inPersonPlace(base.place));
  return MailFactSchema.parse({
    ...rest,
    title: invite.title,
    startsAt: invite.startsAt,
    ...(invite.endsAt === undefined ? {} : { endsAt: invite.endsAt }),
    allDay: invite.allDay,
    ...(place ? { place } : {}),
  });
}

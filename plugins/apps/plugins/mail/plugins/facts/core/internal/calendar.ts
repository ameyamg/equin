import {
  inPersonPlace,
  type MailFact,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  googleCalendarEventUrl,
  type GoogleCalendarDay,
  type GoogleCalendarInsert,
  type GoogleCalendarInsertSpan,
} from "@plugins/integrations/plugins/google-calendar/core";

// "Add to calendar" and "Add a reminder" (the reader's cards), two ways from
// one entry: with the calendar scope granted, the event created at once
// through the Calendar API (`calendarInsertOf`: the email as its source, the
// Gmail link in its description); without it, a Google Calendar
// event-template link (`googleCalendarUrlOf`) — Calendar opens on its
// prefilled "new event" page and nothing is written until the user saves it.

export type CalendarEntry = {
  title: string;
  start: Date;
  /** Null: an hour (timed) or the day itself (whole day). */
  end: Date | null;
  allDay: boolean;
  place: string | null;
};

/** The entry a card adds: an invitation or booking as itself, a deadline as an event at its due time. */
export function calendarEntryOf(fact: MailFact): CalendarEntry | null {
  switch (fact.kind) {
    case "event":
    case "booking":
      return {
        title: fact.title,
        start: new Date(fact.startsAt),
        end: fact.endsAt === undefined ? null : new Date(fact.endsAt),
        allDay: fact.allDay,
        place:
          (fact.place === undefined ? undefined : inPersonPlace(fact.place)) ??
          null,
      };
    case "deadline":
      return {
        title: fact.title,
        start: new Date(fact.dueAt),
        end: null,
        allDay: false,
        place: null,
      };
    case "code":
    case "bill":
    case "renewal":
    case "offer":
    case "delivery":
    case "receipt":
    case "pr":
    case "alert":
      return null;
  }
}

/** When the entry happens: its whole days (in this host's zone), or an hour by default from its start. */
function spanOf(e: CalendarEntry): GoogleCalendarInsertSpan {
  if (e.allDay) {
    // A whole day's end is exclusive: the day after the last.
    const last = e.end ?? e.start;
    const after = new Date(
      last.getFullYear(),
      last.getMonth(),
      last.getDate() + 1,
    );
    return { kind: "days", start: localDay(e.start), end: localDay(after) };
  }
  const end = e.end ?? new Date(e.start.getTime() + 60 * 60_000);
  return { kind: "instants", start: e.start, end };
}

/**
 * The email in Gmail, from its `Message-ID` header (angle brackets or not):
 * Gmail's search by that id, which opens on any device signed in to the
 * account. Null: the message names no id.
 */
export function gmailMessageLink(
  rfc822MessageId: string | null,
): string | null {
  const id = rfc822MessageId?.trim().replace(/^<|>$/g, "") ?? "";
  if (id === "") return null;
  return `https://mail.google.com/mail/#search/rfc822msgid:${encodeURIComponent(id)}`;
}

/** The event description: the email, in Gmail. */
function detailsOf(gmailLink: string | null): { details?: string } {
  return gmailLink === null ? {} : { details: `The email: ${gmailLink}` };
}

/** Google Calendar's prefilled new-event page for the entry, the email's Gmail link in its description. */
export function googleCalendarUrlOf(
  e: CalendarEntry,
  gmailLink: string | null,
): string {
  return googleCalendarEventUrl({
    title: e.title,
    span: spanOf(e),
    ...(e.place !== null ? { location: e.place } : {}),
    ...detailsOf(gmailLink),
  });
}

/** The entry as the event the Calendar API creates: the email as its source (equin's thread), its Gmail link in the description. */
export function calendarInsertOf(
  e: CalendarEntry,
  from: { gmailLink: string | null; threadUrl: string },
): GoogleCalendarInsert {
  return {
    title: e.title,
    span: spanOf(e),
    ...(e.place !== null ? { location: e.place } : {}),
    ...detailsOf(from.gmailLink),
    source: { title: `${e.title} — equin Mail`, url: from.threadUrl },
  };
}

function localDay(d: Date): GoogleCalendarDay {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

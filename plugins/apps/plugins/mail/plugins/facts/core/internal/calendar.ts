import {
  inPersonPlace,
  type MailFact,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  googleCalendarEventUrl,
  type GoogleCalendarDay,
  type GoogleCalendarSpan,
} from "@plugins/integrations/plugins/google-calendar/core";

// "Add to calendar" and "Add a reminder" (the reader's cards): the event as
// a Google Calendar event-template link — Google Calendar opens on its
// prefilled "new event" page, and nothing is written until the user saves
// it there. No calendar scope on the Google connection is needed.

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

/** Google Calendar's prefilled new-event page for the entry. */
export function googleCalendarUrlOf(e: CalendarEntry): string {
  let span: GoogleCalendarSpan;
  if (e.allDay) {
    // A whole day's end is exclusive: the day after the last.
    const last = e.end ?? e.start;
    const after = new Date(
      last.getFullYear(),
      last.getMonth(),
      last.getDate() + 1,
    );
    span = { kind: "days", start: localDay(e.start), end: localDay(after) };
  } else {
    const end = e.end ?? new Date(e.start.getTime() + 60 * 60_000);
    span = { kind: "instants", start: e.start, end };
  }
  return googleCalendarEventUrl({
    title: e.title,
    span,
    ...(e.place !== null ? { location: e.place } : {}),
  });
}

function localDay(d: Date): GoogleCalendarDay {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

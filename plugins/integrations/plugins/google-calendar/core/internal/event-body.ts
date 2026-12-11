import type { GoogleCalendarDay } from "./event-url";

/**
 * When an event the API writes happens. Whole days or real moments only: a
 * floating wall time has no spelling in an insert without a zone the caller
 * does not know (the user's calendar zone), so it cannot be asked for.
 */
export type GoogleCalendarInsertSpan =
  /** Whole days; `end` is EXCLUSIVE — the day after the last. */
  | { kind: "days"; start: GoogleCalendarDay; end: GoogleCalendarDay }
  /** Real moments. */
  | { kind: "instants"; start: Date; end: Date };

/** Where the event came from, shown in Calendar as a link row ("<title> / View source"); seen only by its creator. */
export interface GoogleCalendarSource {
  title: string;
  /** http or https. */
  url: string;
}

/** An event to create through the Calendar API (`events.insert`). */
export interface GoogleCalendarInsert {
  title: string;
  span: GoogleCalendarInsertSpan;
  location?: string;
  details?: string;
  source?: GoogleCalendarSource;
}

const p2 = (n: number) => String(n).padStart(2, "0");

function dateText(d: GoogleCalendarDay): string {
  return `${d.year}-${p2(d.month)}-${p2(d.day)}`;
}

type EventTime = { date: string } | { dateTime: string };

/** The `events.insert` request body for the event (Calendar API v3's Event resource). */
export function googleCalendarEventBody(e: GoogleCalendarInsert): {
  summary: string;
  start: EventTime;
  end: EventTime;
  location?: string;
  description?: string;
  source?: GoogleCalendarSource;
} {
  const [start, end]: [EventTime, EventTime] =
    e.span.kind === "days"
      ? [{ date: dateText(e.span.start) }, { date: dateText(e.span.end) }]
      : [
          { dateTime: e.span.start.toISOString() },
          { dateTime: e.span.end.toISOString() },
        ];
  return {
    summary: e.title,
    start,
    end,
    ...(e.location ? { location: e.location } : {}),
    ...(e.details ? { description: e.details } : {}),
    ...(e.source ? { source: e.source } : {}),
  };
}

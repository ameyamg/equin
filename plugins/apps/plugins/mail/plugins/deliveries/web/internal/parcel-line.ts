import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";
import type {
  MailParcelRow,
  ParcelEvent,
  ParcelState,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { deliveryStepsOf } from "@plugins/apps/plugins/mail/plugins/facts/core";

// What a Deliveries row and its timeline say (the prototype's `parcelRow`,
// `pLead` and `timeline`), pure: the clock and the formatter come in.

const DAY_MS = 86_400_000;

function dayStart(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole days from `a`'s day to `b`'s. */
function daysBetween(a: Date, b: Date): number {
  return Math.round((dayStart(b) - dayStart(a)) / DAY_MS);
}

/** A time the mail gave: an instant at the day's very start is a day with no time. */
function hasTime(at: Date): boolean {
  return at.getHours() !== 0 || at.getMinutes() !== 0;
}

/** A day as the rows say it: "Today", "Yesterday", "Tomorrow", else "Thu 3 Dec". */
export function dayWord(at: Date, now: Date, fmt: DateFormatter): string {
  const d = daysBetween(now, at);
  if (d === 0) return "Today";
  if (d === -1) return "Yesterday";
  if (d === 1) return "Tomorrow";
  return fmt.date(at, { weekday: "short", now });
}

/** The row's lead: a date tile, or a glyph where a date says nothing (or a suspicious sender's warning). */
export type ParcelLead =
  | { kind: "date"; at: Date }
  | { kind: "late" }
  | { kind: "delivered" }
  | { kind: "suspicious" }
  | { kind: "undated" };

/** One cell of the four-step bar: reached, the current one (pulsing), or still to come. */
export type ParcelCell = "on" | "now" | "off";

export type ParcelLine = {
  lead: ParcelLead;
  /** Under the item: shop · carrier · N mails. */
  sub: string;
  cells: readonly [ParcelCell, ParcelCell, ParcelCell, ParcelCell];
  /** Under the bar: the current step and when, or what the parcel waits on. */
  status: string;
  /** On the right, bold: what is next (Today, Pick up, 3 days late…). */
  eta: string;
  /** Under it: by when, or since when. */
  etaSub: string;
};

const TODO_WORD = {
  pickup: "Pick up",
  slot: "Choose a slot",
  pay: "Pay",
  confirm: "Check it",
} as const;

/** The first part of a place ("Tabac du Marché, 12 rue…" → "Tabac du Marché"). */
function placeName(place: string): string {
  return place.split(",")[0]!.trim();
}

/** When a mail came, as the status line says it: a time today, else the weekday or the day. */
function eventWhen(at: Date, now: Date, fmt: DateFormatter): string {
  const d = daysBetween(at, now);
  if (d === 0) return fmt.time(at);
  if (d === 1) return "yesterday";
  if (d < 7) return fmt.weekday(at, "short");
  return fmt.date(at, { now });
}

/** Everything a Deliveries row draws besides its item. */
export function parcelLine(
  p: MailParcelRow,
  state: ParcelState,
  now: Date,
  fmt: DateFormatter,
): ParcelLine {
  const { detail } = p;
  const steps = deliveryStepsOf(detail.relay);
  const mails = detail.events.length;
  const sub = [p.shop, p.carrier, mails > 1 ? `${mails} mails` : null]
    .filter((s): s is string => s !== null && s !== "")
    .join(" · ");
  const cells = ([1, 2, 3, 4] as const).map((i): ParcelCell =>
    i < detail.step || (i === detail.step && detail.step === 4)
      ? "on"
      : i === detail.step
        ? state.section === "late"
          ? "on"
          : "now"
        : "off",
  ) as unknown as ParcelLine["cells"];
  const last = detail.events[detail.events.length - 1];
  const lastAt = new Date(last?.at ?? p.lastAt);

  let lead: ParcelLead;
  let status: string;
  let eta: string;
  let etaSub = "";
  const dated = (at: Date | null): ParcelLead =>
    at === null || daysBetween(now, at) > 13 || daysBetween(now, at) < -13
      ? { kind: "undated" }
      : { kind: "date", at };
  switch (state.section) {
    case "need": {
      const todo = state.todo!;
      lead = dated(todo.by ?? p.eta);
      eta = TODO_WORD[todo.kind];
      if (todo.by !== null)
        etaSub = `by ${fmt.date(todo.by, { weekday: "short", now })}`;
      break;
    }
    case "late": {
      lead = { kind: "late" };
      const late = daysBetween(p.eta!, now);
      eta = `${late} day${late === 1 ? "" : "s"} late`;
      etaSub = `was due ${fmt.date(p.eta!, { weekday: "short", now })}`;
      break;
    }
    case "check":
      // Only mails from senders Mail could not confirm tell of it: what is
      // next is the user's check, not the parcel's ETA.
      lead = { kind: "suspicious" };
      eta = "Check sender";
      etaSub = fmt.date(lastAt, { weekday: "short", now });
      break;
    case "gone":
      lead = { kind: "delivered" };
      eta = steps[3];
      etaSub = fmt.date(lastAt, { weekday: "short", now });
      break;
    case "today":
      lead = dated(p.eta ?? now);
      eta = "Today";
      if (p.eta !== null && hasTime(p.eta)) etaSub = `by ${fmt.time(p.eta)}`;
      break;
    case "way":
      lead = dated(p.eta);
      if (detail.step === 1) {
        // Not shipped yet: what is next is the shipping; by when it should
        // arrive only if the mail says so.
        eta = "Not shipped";
        if (p.eta !== null)
          etaSub = `by ${fmt.date(p.eta, { weekday: "short", now })}`;
      } else if (p.eta !== null) {
        eta = dayWord(p.eta, now, fmt);
        if (hasTime(p.eta)) etaSub = `by ${fmt.time(p.eta)}`;
      } else eta = "On its way";
      break;
  }
  if (state.section === "late") {
    const quiet = daysBetween(lastAt, now);
    status = `No news for ${quiet} day${quiet === 1 ? "" : "s"}`;
  } else if (detail.relay && detail.step === 3 && detail.pickup !== null) {
    status = `At ${placeName(detail.pickup.place)}`;
  } else if (detail.step === 4) {
    status = `${steps[3]} ${fmt.date(lastAt, { weekday: "short", now })}`;
  } else {
    status = `${steps[detail.step - 1]} · ${eventWhen(lastAt, now, fmt)}`;
  }
  return { lead, sub, cells, status, eta, etaSub };
}

/** One line of a parcel's timeline: a mail that came, or a step still to come. */
export type TimelineEntry =
  | {
      kind: "event";
      event: ParcelEvent;
      /** "Thu 26 Nov", "Today 07:40". */
      when: string;
      /** The step the mail reached ("Shipped"). */
      what: string;
      /** What it said beyond its step. */
      note: string | null;
    }
  | { kind: "waiting"; what: string };

/**
 * A parcel's timeline (the prototype's `timeline`): its mails, oldest first,
 * then the steps it has not reached and no mail named, as hollow dots.
 */
export function timelineOf(
  p: MailParcelRow,
  now: Date,
  fmt: DateFormatter,
): TimelineEntry[] {
  const steps = deliveryStepsOf(p.detail.relay);
  const events: TimelineEntry[] = p.detail.events.map((event) => {
    const at = new Date(event.at);
    const day = dayWord(at, now, fmt);
    const today = daysBetween(at, now) === 0;
    return {
      kind: "event",
      event,
      when: today ? `${day} ${fmt.time(at)}` : day,
      what: steps[event.step - 1]!,
      note: event.status,
    };
  });
  const seen = new Set(p.detail.events.map((e) => e.step));
  const waiting: TimelineEntry[] = steps
    .map((what, i) => ({ what, step: i + 1 }))
    .filter((s) => s.step > p.detail.step && !seen.has(s.step))
    .map((s) => ({ kind: "waiting", what: s.what }));
  return [...events, ...waiting];
}

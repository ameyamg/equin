import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";
import { hash53 } from "@plugins/packages/plugins/string-hash/core";
import type {
  MailTripRow,
  TripItem,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

// What a trip's card, its itinerary and its reader note say (the
// prototype's `tripHead`, `tripItem`, `tripBody` and `tripNote`), pure: the
// clock and the formatter come in.

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

function dayStart(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole days from `a`'s day to `b`'s. */
function daysBetween(a: Date, b: Date): number {
  return Math.round((dayStart(b) - dayStart(a)) / DAY_MS);
}

/** The categorical colours a trip is drawn in (the 10th, a grey, left out). */
const TRIP_COLORS = 9;

/** A trip's colour: one of the categorical tokens, the same for its id every time. */
export function tripColor(id: string): string {
  return `var(--categorical-${(hash53(id) % TRIP_COLORS) + 1})`;
}

/**
 * A trip's dates: "Fri 11 – Tue 15 Dec" (one month written once), "Mon 30
 * Nov – Thu 3 Dec", in the user's date order; the year only when it is not
 * this year's.
 */
export function tripRange(
  startsAt: Date,
  endsAt: Date,
  now: Date,
  fmt: DateFormatter,
): string {
  const end = fmt.date(endsAt, { weekday: "short", now });
  if (startsAt.toDateString() === endsAt.toDateString()) return end;
  const sameMonth =
    startsAt.getFullYear() === endsAt.getFullYear() &&
    startsAt.getMonth() === endsAt.getMonth();
  // Day first ("15 Dec"): the month is written once, after the end.
  const dayFirst = /^\d/.test(fmt.date(endsAt, { year: "never" }));
  const start =
    sameMonth && dayFirst
      ? `${fmt.weekday(startsAt, "short")} ${startsAt.getDate()}`
      : fmt.date(startsAt, { weekday: "short", now });
  return `${start} – ${end}`;
}

/** "4 nights", "1 night", "Day trip". */
export function nightsWord(nights: number): string {
  if (nights === 0) return "Day trip";
  return nights === 1 ? "1 night" : `${nights} nights`;
}

/** Under a trip's name: its dates and how many nights. */
export function tripSub(
  trip: MailTripRow,
  now: Date,
  fmt: DateFormatter,
): string {
  return `${tripRange(trip.startsAt, trip.endsAt, now, fmt)} · ${nightsWord(trip.detail.nights)}`;
}

/** Where a trip stands: under way, or still ahead (the view hides ended ones). */
export type TripSection = "now" | "up";

export function tripSection(trip: MailTripRow, now: Date): TripSection {
  return trip.startsAt.getTime() <= now.getTime() ? "now" : "up";
}

/** How far off it is: "Now", "Today", "Tomorrow", "In 11 days", "In 6 weeks". */
export function tripCountdown(trip: MailTripRow, now: Date): string {
  if (trip.startsAt.getTime() <= now.getTime()) return "Now";
  const d = daysBetween(now, trip.startsAt);
  if (d <= 0) return "Today";
  if (d === 1) return "Tomorrow";
  if (d < 21) return `In ${d} days`;
  return `In ${Math.round(d / 7)} weeks`;
}

/** One day of the itinerary: its date and its items, in time order. */
export type TripDay = { day: Date; items: TripItem[] };

/** The itinerary by day (the items are in time order already). */
export function tripDays(items: readonly TripItem[]): TripDay[] {
  const days: TripDay[] = [];
  for (const item of items) {
    const at = new Date(item.at);
    const last = days[days.length - 1];
    if (last !== undefined && last.day.toDateString() === at.toDateString())
      last.items.push(item);
    else days.push({ day: new Date(dayStart(at)), items: [item] });
  }
  return days;
}

const ARRIVES: Partial<Record<TripItem["type"], string>> = {
  flight: "lands",
  train: "arrives",
  bus: "arrives",
  ferry: "arrives",
};

/**
 * An item's first line: a leg says where from and where to ("Paris →
 * Lisbon" — its number is on the line under it), a check-out says so of the
 * stay it ends; anything else is the booking's own title.
 */
export function itemTitle(item: TripItem): string {
  if (item.type === "checkout") return `Check out of ${item.title}`;
  if (
    ARRIVES[item.type] !== undefined &&
    item.from !== null &&
    item.to !== null
  )
    return `${item.from} → ${item.to}`;
  return item.title;
}

/** An item's time on its day's line ("07:10"); none for an all-day one. */
export function itemTime(item: TripItem, fmt: DateFormatter): string {
  return item.allDay ? "" : fmt.time(new Date(item.at));
}

/** The time it had before it moved, struck out above its time ("17:35", or "Mon 14 Dec, 17:35" from another day). */
export function itemWas(item: TripItem, fmt: DateFormatter): string | null {
  if (item.was === null) return null;
  const was = new Date(item.was);
  return was.toDateString() === new Date(item.at).toDateString()
    ? fmt.time(was)
    : fmt.dateTime(was, { weekday: "short" });
}

/** A span in words: "45 min", "1 h 30 min", "2 days". */
function spanWords(ms: number): string {
  const minutes = Math.round(ms / MINUTE_MS);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h} h` : `${h} h ${m} min`;
  }
  const days = Math.round(minutes / (24 * 60));
  return days === 1 ? "1 day" : `${days} days`;
}

/** When a mail came, as the moved note says it: "today", "yesterday", "on Thu 3 Dec". */
function toldWhen(at: Date, now: Date, fmt: DateFormatter): string {
  const d = daysBetween(at, now);
  if (d === 0) return "today";
  if (d === 1) return "yesterday";
  return `on ${fmt.date(at, { weekday: "short", now })}`;
}

/**
 * The note under an item: a moved one says by how much and who told when
 * ("Moved by 45 min · TAP told you today") — a warning; else the booking's
 * own note. Null: nothing to say.
 */
export function itemNote(
  item: TripItem,
  now: Date,
  fmt: DateFormatter,
): { text: string; warn: boolean } | null {
  if (item.was !== null) {
    const delta = new Date(item.at).getTime() - new Date(item.was).getTime();
    const moved =
      delta >= 0
        ? `Moved by ${spanWords(delta)}`
        : `Moved ${spanWords(-delta)} earlier`;
    const told =
      item.changedAt === null
        ? null
        : `${item.changedBy ?? "The mail"} told you ${toldWhen(new Date(item.changedAt), now, fmt)}`;
    return { text: told === null ? moved : `${moved} · ${told}`, warn: true };
  }
  return item.note === null ? null : { text: item.note, warn: false };
}

/**
 * An item's second line, what one would otherwise dig out of its mail: a leg's
 * number and when it lands ("TP 441 · lands 08:45 · Orly 1"), a stay's
 * check-in and nights ("Check-in from 15:00 · 3 nights · Rua da Emenda 84"),
 * a check-out's deadline, else where it is and until when.
 */
export function itemSub(item: TripItem, fmt: DateFormatter): string {
  const at = new Date(item.at);
  const end = item.endsAt === null ? null : new Date(item.endsAt);
  const time = (d: Date) => fmt.time(d);
  const parts: (string | null)[] = [];
  switch (item.type) {
    case "flight":
    case "train":
    case "bus":
    case "ferry":
      parts.push(
        item.number,
        end === null ? null : `${ARRIVES[item.type]} ${time(end)}`,
        item.place,
      );
      break;
    case "stay": {
      const nights = end === null ? null : daysBetween(at, end);
      parts.push(
        item.allDay ? null : `Check-in from ${time(at)}`,
        nights === null || nights <= 0 ? null : nightsWord(nights),
        item.place,
      );
      break;
    }
    case "checkout":
      parts.push(item.allDay ? null : `By ${time(at)}`, item.place);
      break;
    case "car":
      parts.push(
        item.place,
        end === null
          ? null
          : `returns ${fmt.date(end, { weekday: "short" })}, ${time(end)}`,
      );
      break;
    case "table":
    case "activity":
    case "other":
      parts.push(
        item.place,
        end === null || item.allDay ? null : `until ${time(end)}`,
      );
  }
  return parts.filter((p): p is string => p !== null && p !== "").join(" · ");
}

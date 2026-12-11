import { z } from "zod";
import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import {
  liveCollection,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { zoneWallClock } from "@plugins/packages/plugins/wall-clock/core";
import {
  instantOfWhen,
  MAIL_TRAVEL_TYPES,
  type MailFact,
  type MailJourney,
  type MailTravelType,
} from "./fact";

// Trips (research/2026-12-11-apps-mail-trips.md): one row per TRIP, read out
// of the travel reservation mails whose dates and places chain together —
// a flight out, the stay, the flight back, a table booked there — plus the
// mail people sent about it (a sort's `journey`). Merged here
// (`groupTrips`, pure), as Deliveries merges parcels. Every trip is served:
// a few a year, and the Inbox folds a trip's mail under it (`threadTrips`,
// the sorting deriver's `trip`) for as long as the mail is there.

export type MailBookingFact = Extract<MailFact, { kind: "booking" }>;

/** One sorted mail with a booking fact, a journey, or both: what trips are made from. */
export type TripMail = {
  messageId: string;
  threadId: string;
  /** The message's date. */
  sentAt: Date;
  /** Who sent it (a name, else the address); null: not known (the thread left the cache). */
  from: string | null;
  /** Its booking; null: it carries none (a journey only). */
  fact: MailBookingFact | null;
  /** The journey of the user's own it is about; null: none. */
  journey: MailJourney | null;
};

/** What a trip's id starts with: a fold value that is a trip (the Inbox's trip bundles). */
export const TRIP_ID_PREFIX = "t:";

/** Whether a fold value is a trip's id (`t:…`), not a bundle's. */
export function isTripId(value: string): boolean {
  return value.startsWith(TRIP_ID_PREFIX);
}

/** What draws a trip's tile: its first leg's kind of transport, else a stay. */
export const TRIP_ICONS = [
  "flight",
  "train",
  "bus",
  "ferry",
  "car",
  "stay",
] as const;
export type TripIcon = (typeof TRIP_ICONS)[number];

/** How a trip's icon draws: the glyph of its tile, its Inbox row and its Bundle option. */
export const TRIP_ICON_REFS: Record<TripIcon, IconRef> = {
  flight: symbol("flight"),
  train: symbol("train"),
  bus: symbol("directions-bus"),
  ferry: symbol("directions-boat"),
  car: symbol("directions-car"),
  stay: symbol("hotel"),
};

const TRANSPORT = new Set<MailTravelType>([
  "flight",
  "train",
  "bus",
  "ferry",
  "car",
]);
/** What a trip is built of: a leg or a stay (a table or an activity only joins one). */
const isCore = (t: MailTravelType) => TRANSPORT.has(t) || t === "stay";

const InstantText = z.iso.datetime();

const TripItemSchema = z.object({
  /** What ties one reservation's mails together: its number, else its reference, type and route. */
  key: z.string(),
  /** `checkout`: a stay's end, its own item on the day it ends. */
  type: z.enum([...MAIL_TRAVEL_TYPES, "checkout"]),
  title: z.string(),
  /** When it starts (the newest mail's word). */
  at: InstantText,
  allDay: z.boolean(),
  endsAt: InstantText.nullable(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  place: z.string().nullable(),
  number: z.string().nullable(),
  reference: z.string().nullable(),
  /** The start it had before it moved; null: it never moved. */
  was: InstantText.nullable(),
  /** When the mail that moved it came, and who sent it. */
  changedAt: InstantText.nullable(),
  changedBy: z.string().nullable(),
  note: z.string().nullable(),
  /** The newest mail that tells of it. */
  messageId: z.string(),
  threadId: z.string(),
});
export type TripItem = z.infer<typeof TripItemSchema>;

/** A trip's items, at most (legs, stays, tables, check-outs). */
export const TRIP_ITEMS_MAX = 60;
/** A trip's mails, at most. */
export const TRIP_MAILS_MAX = 100;

export const TripDetailSchema = z.object({
  icon: z.enum(TRIP_ICONS),
  /** Nights between its start and its end. */
  nights: z.number().int().min(0),
  /** Its itinerary, in time order. */
  items: cappedList(TripItemSchema, { max: TRIP_ITEMS_MAX }),
  /** Every mail of the trip (its bookings' and people's), oldest first. */
  mails: cappedList(
    z.object({ threadId: z.string(), messageId: z.string(), at: InstantText }),
    { max: TRIP_MAILS_MAX },
  ),
  /** The newest change to one of its items ("Return flight moved to 18:20"); null: none. */
  news: z
    .object({
      text: z.string(),
      at: InstantText,
      from: z.string().nullable(),
      threadId: z.string(),
    })
    .nullable(),
});
export type TripDetail = z.infer<typeof TripDetailSchema>;

/**
 * `mail.trips`: the trips in the account's sorted mail, merged from their
 * reservations and the mail about them. Served external by `mail/sorting`,
 * re-read on every change the Mail cache announces. Every trip is served —
 * the view hides past ones, the Inbox's trip rows are named from it.
 */
export const mailTrips = liveCollection("mail.trips", {
  fields: {
    name: textField({ label: "Trip", primary: true }),
    startsAt: dateField({ label: "Starts" }),
    endsAt: dateField({ label: "Ends" }),
    /** Its newest mail. */
    lastAt: dateField({ label: "Last news" }),
  },
  carry: {
    fields: {
      /** `t:` its oldest booking mail's message id. */
      id: textField(),
      detail: jsonField({ schema: TripDetailSchema }),
    },
  },
  id: "id",
  all: {
    orderBy: [["startsAt", "desc"]],
    unbounded: {
      reason:
        "the trips in the sorted mail: a few a year, read from new mail only, never backfilled",
      budget: 500,
    },
  },
});

/** One trip: a row of {@link mailTrips}. */
export type MailTripRow =
  typeof mailTrips extends LiveRowsCollection<infer R> ? R : never;

// ── grouping ──

const DAY_MS = 86_400_000;
/** Spans this close are one trip (rule 2). */
const NEAR_MS = DAY_MS;
/** A leg leaving X this soon after a leg to X is the same trip (rule 3). */
const CHAIN_MS = 30 * DAY_MS;
/** A journey named only by its place joins a trip it was written this close to. */
const JOURNEY_BEFORE_MS = 120 * DAY_MS;
const JOURNEY_AFTER_MS = 14 * DAY_MS;

/** One reservation: a booking fact, or one of its parts. */
type Reservation = {
  mail: TripMail;
  /** Which of the mail's reservations: 0 the fact itself, 1… its parts. */
  index: number;
  type: MailTravelType;
  title: string;
  start: number;
  end: number;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  place: string | null;
  from: string | null;
  to: string | null;
  city: string | null;
  number: string | null;
  reference: string | null;
  previousStartsAt: string | null;
  note: string | null;
};

/** A city as compared: no accents, no case, words only. */
function normalCity(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const c = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return c === "" ? null : c;
}

/** A reference or a number as compared: letters and digits, upper case. */
function normalId(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const id = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return id === "" ? null : id;
}

/**
 * A mail's reservations: its booking, then its parts. A booking stored
 * before trips has no type: it is no trip's.
 */
function reservationsOf(mail: TripMail): Reservation[] {
  const f = mail.fact;
  if (f === null || f.type === undefined) return [];
  const one = (
    index: number,
    r: {
      type: MailTravelType;
      title: string;
      startsAt: string;
      endsAt?: string;
      place?: string;
      from?: string;
      to?: string;
      city?: string;
      number?: string;
    },
  ): Reservation => {
    const start = new Date(r.startsAt).getTime();
    const end = r.endsAt === undefined ? start : new Date(r.endsAt).getTime();
    return {
      mail,
      index,
      type: r.type,
      title: r.title,
      start,
      end: Math.max(start, end),
      startsAt: r.startsAt,
      endsAt: r.endsAt ?? null,
      allDay: f.allDay,
      place: r.place ?? null,
      from: r.from ?? null,
      to: r.to ?? null,
      city: r.city ?? null,
      number: r.number ?? null,
      reference: f.reference ?? null,
      previousStartsAt: index === 0 ? (f.previousStartsAt ?? null) : null,
      note: index === 0 ? (f.note ?? null) : null,
    };
  };
  return [
    one(0, { ...f, type: f.type }),
    ...(f.parts ?? []).map((p, i) => one(i + 1, p)),
  ];
}

const near = (a: Reservation, b: Reservation) =>
  a.start <= b.end + NEAR_MS && b.start <= a.end + NEAR_MS;

/** Rule 3: `b` leaves where `a` went, within 30 days of it. */
function chains(a: Reservation, b: Reservation): boolean {
  if (!TRANSPORT.has(a.type) || !TRANSPORT.has(b.type)) return false;
  const to = normalCity(a.to);
  return (
    to !== null &&
    to === normalCity(b.from) &&
    b.start >= a.start &&
    b.start - a.end <= CHAIN_MS
  );
}

/** A trip as it is built: its reservations and the journeys joined to it. */
type Group = {
  reservations: Reservation[];
  journeys: { mail: TripMail; journey: MailJourney }[];
  start: number;
  end: number;
};

/** Where a trip started from: its first leg's `from`. */
function originOf(rs: readonly Reservation[]): string | null {
  const first = [...rs]
    .filter((r) => TRANSPORT.has(r.type))
    .sort((a, b) => a.start - b.start)[0];
  return normalCity(first?.from);
}

/** The places a trip goes to: its legs' destinations and its stays' cities, less where it started. */
function citiesOf(g: Group): Set<string> {
  const origin = originOf(g.reservations);
  const out = new Set<string>();
  for (const r of g.reservations)
    for (const c of [normalCity(r.to), normalCity(r.city)])
      if (c !== null && c !== origin) out.add(c);
  for (const j of g.journeys) {
    const c = normalCity(j.journey.place);
    if (c !== null && c !== origin) out.add(c);
  }
  return out;
}

const spanOf = (rs: readonly Reservation[]) => ({
  start: Math.min(...rs.map((r) => r.start)),
  end: Math.max(...rs.map((r) => r.end)),
});

/** A journey's days as instants in `zone`: the first day's start, the last day's last instant (so a trip's end reads as that day, not the next). */
function journeySpan(
  j: MailJourney,
  zone: string,
): { start: number; end: number } | null {
  const first = j.startsOn ?? j.endsOn;
  const last = j.endsOn ?? j.startsOn;
  if (first === undefined || last === undefined) return null;
  return {
    start: new Date(instantOfWhen({ date: first }, zone)).getTime(),
    end: new Date(instantOfWhen({ date: last }, zone)).getTime() + DAY_MS - 1,
  };
}

/** The reservations of each trip and the journeys joined to it (union-find, then joining). */
function tripGroups(mails: readonly TripMail[], zone: string): Group[] {
  const rs = mails.flatMap(reservationsOf);
  const parent = rs.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const union = (a: number, b: number) => {
    parent[root(a)] = root(b);
  };
  // Rule 1: one mail's reservations, and those sharing a reference.
  const owner = new Map<string, number>();
  rs.forEach((r, i) => {
    for (const k of [
      `m:${r.mail.messageId}`,
      ...(normalId(r.reference) === null ? [] : [`r:${normalId(r.reference)}`]),
    ]) {
      const seen = owner.get(k);
      if (seen === undefined) owner.set(k, i);
      else union(i, seen);
    }
  });
  // Rules 2 and 3, between legs and stays only.
  for (let i = 0; i < rs.length; i++)
    for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i]!;
      const b = rs[j]!;
      if (!isCore(a.type) || !isCore(b.type)) continue;
      if (near(a, b) || chains(a, b) || chains(b, a)) union(i, j);
    }
  const byRoot = new Map<number, Reservation[]>();
  rs.forEach((r, i) => {
    const k = root(i);
    const g = byRoot.get(k);
    if (g === undefined) byRoot.set(k, [r]);
    else g.push(r);
  });
  const trips: Group[] = [];
  const loose: Reservation[][] = [];
  for (const g of byRoot.values()) {
    if (g.some((r) => isCore(r.type)))
      trips.push({ reservations: g, journeys: [], ...spanOf(g) });
    else loose.push(g);
  }
  // A table or an activity joins the trip whose span holds it, in its city
  // when it names one; anything else alone is no trip.
  for (const g of loose) {
    const r = g.find((x) => x.type === "table" || x.type === "activity");
    if (r === undefined) continue;
    const city = normalCity(r.city);
    const host = trips.find(
      (t) =>
        r.start >= t.start &&
        r.start <= t.end &&
        (city === null || citiesOf(t).has(city)),
    );
    if (host !== undefined) host.reservations.push(...g);
  }
  // A journey joins the trip its place or its days point at.
  const tripOfMail = new Map<string, Group>();
  for (const t of trips)
    for (const r of t.reservations) tripOfMail.set(r.mail.messageId, t);
  for (const mail of mails) {
    if (mail.journey === null) continue;
    const host =
      tripOfMail.get(mail.messageId) ??
      journeyHost(mail, mail.journey, trips, zone);
    if (host !== null) host.journeys.push({ mail, journey: mail.journey });
  }
  // A journey's days widen its trip (the days around the bookings).
  for (const t of trips)
    for (const j of t.journeys) {
      const span = journeySpan(j.journey, zone);
      if (span === null) continue;
      t.start = Math.min(t.start, span.start);
      t.end = Math.max(t.end, span.end);
    }
  return trips;
}

/**
 * The trip a journey mail with no booking of its own joins: by its place
 * (a trip city) and by its days (touching the trip's span) — both first,
 * then its days, then its place alone (the mail written within months
 * before the trip or days after it). Of several, the one starting nearest
 * the mail. Null: none.
 */
function journeyHost(
  mail: TripMail,
  journey: MailJourney,
  trips: readonly Group[],
  zone: string,
): Group | null {
  const place = normalCity(journey.place);
  const span = journeySpan(journey, zone);
  const sent = mail.sentAt.getTime();
  let best: { t: Group; rank: number; distance: number } | null = null;
  for (const t of trips) {
    const byPlace = place !== null && citiesOf(t).has(place);
    const byDays =
      span !== null &&
      span.start <= t.end + NEAR_MS &&
      t.start <= span.end + NEAR_MS;
    const rank =
      byPlace && byDays
        ? 0
        : byDays
          ? 1
          : byPlace &&
              span === null &&
              sent >= t.start - JOURNEY_BEFORE_MS &&
              sent <= t.end + JOURNEY_AFTER_MS
            ? 2
            : null;
    if (rank === null) continue;
    const distance = Math.abs(t.start - sent);
    if (
      best === null ||
      rank < best.rank ||
      (rank === best.rank && distance < best.distance)
    )
      best = { t, rank, distance };
  }
  return best?.t ?? null;
}

/** What ties one reservation's mails: its number, else its reference, type and route. */
function itemKeyOf(r: Reservation): string {
  const n = normalId(r.number);
  if (n !== null) return `n:${n}`;
  const ref = normalId(r.reference);
  if (ref !== null)
    return `r:${ref}|${r.type}|${normalCity(r.from) ?? ""}|${normalCity(r.to) ?? ""}`;
  return `m:${r.mail.messageId}#${r.index}`;
}

const byMail = (a: Reservation, b: Reservation) =>
  a.mail.sentAt.getTime() - b.mail.sentAt.getTime() ||
  cmp(a.mail.messageId, b.mail.messageId) ||
  a.index - b.index;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * One item from its reservations' versions, oldest mail first: the newest
 * wins; it moved when a mail says so (`previousStartsAt`) or starts it at
 * another time than the mail before — the last such move is kept.
 */
function itemOf(key: string, versions: readonly Reservation[]): TripItem {
  const last = versions[versions.length - 1]!;
  let c: { was: string; at: Date; by: string | null } | null = null;
  for (let i = 0; i < versions.length; i++) {
    const v = versions[i]!;
    const before = i === 0 ? null : versions[i - 1]!;
    const was =
      v.previousStartsAt ??
      (before !== null && before.start !== v.start ? before.startsAt : null);
    if (was !== null && new Date(was).getTime() !== v.start)
      c = { was, at: v.mail.sentAt, by: v.mail.from };
  }
  return {
    key,
    type: last.type,
    title: last.title,
    at: iso(last.start),
    allDay: last.allDay,
    endsAt: last.endsAt === null ? null : iso(last.end),
    from: last.from,
    to: last.to,
    place: last.place ?? last.city,
    number: last.number,
    reference: last.reference,
    was: c === null ? null : iso(new Date(c.was).getTime()),
    changedAt: c === null ? null : c.at.toISOString(),
    changedBy: c?.by ?? null,
    note: last.note,
    messageId: last.mail.messageId,
    threadId: last.mail.threadId,
  };
}

/** A stay's end, as its own item on the day it ends. */
function checkoutOf(stay: TripItem): TripItem {
  return {
    ...stay,
    key: `${stay.key}:checkout`,
    type: "checkout",
    at: stay.endsAt!,
    endsAt: null,
    was: null,
    changedAt: null,
    changedBy: null,
    note: null,
  };
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** What a moved item is called in the trip's news. */
function itemLabel(item: TripItem, origin: string | null): string {
  switch (item.type) {
    case "flight":
    case "train":
    case "bus":
    case "ferry": {
      const kind = item.type[0]!.toUpperCase() + item.type.slice(1);
      return origin !== null && normalCity(item.to) === origin
        ? `Return ${item.type}`
        : kind;
    }
    case "car":
      return "Car pick-up";
    case "stay":
      return "Check-in";
    case "checkout":
      return "Check-out";
    case "table":
    case "activity":
    case "other":
      return item.title;
  }
}

/**
 * The news a moved item makes, as a sentence: "Return flight moved to
 * 18:20" — its new time, with its day when the day moved too (in `zone`).
 */
function newsText(item: TripItem, origin: string | null, zone: string): string {
  const now = zoneWallClock(new Date(item.at), zone);
  const was = zoneWallClock(new Date(item.was!), zone);
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${now.day} ${MONTHS[now.month - 1]}`;
  const time = `${two(now.hour)}:${two(now.minute)}`;
  const sameDay =
    now.year === was.year && now.month === was.month && now.day === was.day;
  const when = item.allDay ? day : sameDay ? time : `${day}, ${time}`;
  return `${itemLabel(item, origin)} moved to ${when}`;
}

/**
 * The nights between two instants: calendar days from the first's day to
 * the last's in `zone` (an all-day span ends at its last day's end, so the
 * midnight that closes it is not one more night).
 */
function nightsBetween(start: number, end: number, zone: string): number {
  const day = (ms: number) => {
    const w = zoneWallClock(new Date(ms), zone);
    return Date.UTC(w.year, w.month - 1, w.day);
  };
  const last =
    day(end) > day(start) && day(end) === day(end - 1) + DAY_MS ? end - 1 : end;
  return Math.max(0, Math.round((day(last) - day(start)) / DAY_MS));
}

/** One trip from its group. */
function tripOf(g: Group, zone: string): MailTripRow {
  const rs = [...g.reservations].sort(byMail);
  const versions = new Map<string, Reservation[]>();
  for (const r of rs) {
    const k = itemKeyOf(r);
    const list = versions.get(k);
    if (list === undefined) versions.set(k, [r]);
    else list.push(r);
  }
  const items: TripItem[] = [];
  for (const [k, v] of versions) {
    const item = itemOf(k, v);
    items.push(item);
    if (item.type === "stay" && item.endsAt !== null)
      items.push(checkoutOf(item));
  }
  items.sort((a, b) => cmp(a.at, b.at) || cmp(a.key, b.key));
  const origin = originOf(rs);
  const firstStay = items.find(
    (i) => i.type === "stay" && versions.get(i.key)!.at(-1)!.city !== null,
  );
  const firstLeg = items.find(
    (i) => TRANSPORT.has(i.type as MailTravelType) && i.to !== null,
  );
  const name =
    (firstStay === undefined
      ? undefined
      : versions.get(firstStay.key)!.at(-1)!.city) ??
    g.journeys[0]?.journey.place ??
    firstLeg?.to ??
    items[0]!.title;
  const legs = items.filter((i) => TRANSPORT.has(i.type as MailTravelType));
  const icon: TripIcon = (legs[0]?.type as TripIcon | undefined) ?? "stay";
  const mails = new Map<string, TripMail>();
  for (const r of rs) mails.set(r.mail.messageId, r.mail);
  for (const j of g.journeys) mails.set(j.mail.messageId, j.mail);
  const mailList = [...mails.values()].sort(
    (a, b) =>
      a.sentAt.getTime() - b.sentAt.getTime() || cmp(a.messageId, b.messageId),
  );
  const moved = items
    .filter((i) => i.changedAt !== null)
    .sort((a, b) => cmp(a.changedAt!, b.changedAt!));
  const newest = moved[moved.length - 1];
  return {
    id: tripIdOf(rs),
    name,
    startsAt: new Date(g.start),
    endsAt: new Date(g.end),
    lastAt: mailList[mailList.length - 1]!.sentAt,
    detail: {
      icon,
      nights: nightsBetween(g.start, g.end, zone),
      items: items.slice(0, TRIP_ITEMS_MAX),
      mails: mailList.slice(-TRIP_MAILS_MAX).map((m) => ({
        threadId: m.threadId,
        messageId: m.messageId,
        at: m.sentAt.toISOString(),
      })),
      news:
        newest === undefined
          ? null
          : {
              text: newsText(newest, origin, zone),
              at: newest.changedAt!,
              from: newest.changedBy,
              threadId: newest.threadId,
            },
    },
  };
}

/** A trip's id: `t:` its oldest booking mail's message id (a person's mail joining it never renames it). */
function tripIdOf(byMailOrder: readonly Reservation[]): string {
  return `${TRIP_ID_PREFIX}${byMailOrder[0]!.mail.messageId}`;
}

/**
 * The trips `mails` make (research/2026-12-11-apps-mail-trips.md §2).
 * Reservations — a booking and each of its parts — are one trip when they
 * come in one mail or share a reference (1), their spans overlap or lie
 * within a day (2, a stay spanning check-in to check-out), or a leg to X is
 * followed within 30 days by a leg leaving X (3). Then a table or an
 * activity joins the trip whose span holds it (in one of its cities, when it
 * names one), and a journey mail the trip its place or days point at,
 * widening its span. Only a group with a leg or a stay is a trip. Times of
 * day are read in `zone` (the user's). Latest first. Pure.
 */
export function groupTrips(
  mails: readonly TripMail[],
  zone: string,
): MailTripRow[] {
  return tripGroups(mails, zone)
    .map((g) => tripOf(g, zone))
    .sort(
      (a, b) => b.startsAt.getTime() - a.startsAt.getTime() || cmp(a.id, b.id),
    );
}

/**
 * Which trip each thread's mail belongs to, by thread id ({@link groupTrips}'
 * grouping and ids). A thread with mail in two trips is its newest trip
 * mail's. Pure.
 */
export function threadTrips(
  mails: readonly TripMail[],
  zone: string,
): Map<string, string> {
  const newest = new Map<string, { at: number; trip: string }>();
  for (const g of tripGroups(mails, zone)) {
    const trip = tripIdOf([...g.reservations].sort(byMail));
    for (const m of [
      ...g.reservations.map((r) => r.mail),
      ...g.journeys.map((j) => j.mail),
    ]) {
      const at = m.sentAt.getTime();
      const seen = newest.get(m.threadId);
      if (seen === undefined || at >= seen.at)
        newest.set(m.threadId, { at, trip });
    }
  }
  return new Map([...newest].map(([t, v]) => [t, v.trip]));
}

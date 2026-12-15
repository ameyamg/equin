import { z } from "zod";
import {
  wallClockToInstant,
  zoneWallClock,
} from "@plugins/packages/plugins/wall-clock/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import type { MailFactKind } from "./sender-key";

// The facts stage 2 extracts (Mail v2 design §4): one per message at most,
// a discriminated union on `kind`. Stored in `mail_message_sorts.fact`
// (times as UTC instants, ISO text), drawn on the row (task 7) and listed by
// Upcoming (task 8).
//
// The model never writes an instant: it reads a clock face in the mail
// ("Sat 6 Dec, 19:30", "valid for 10 minutes" against the mail's date) and
// answers the date, the time and, when the mail names a zone, its UTC offset
// (`ModelWhen`); `packages/wall-clock` turns that into the instant, in the
// user's own zone when the mail names none. So both shapes are made by ONE factory over the
// time field's type: the model's and the stored one cannot drift apart.

const MoneySchema = z.object({
  /** Signed: an overdraft or a refund is negative. */
  amount: z.number(),
  /** ISO 4217 (`EUR`, `USD`). */
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export type MailMoney = z.infer<typeof MoneySchema>;

const short = (max: number) => z.string().min(1).max(max);

/**
 * What a delivery may ask of the person (besides picking up a parcel at its
 * pickup point): choose a delivery slot, pay a fee (customs, a balance),
 * confirm it arrived in good order (a second-hand marketplace's receipt).
 */
export const MAIL_DELIVERY_TODOS = ["slot", "pay", "confirm"] as const;
export type MailDeliveryTodo = (typeof MAIL_DELIVERY_TODOS)[number];

/** A stored or given code's expiry: an optional time of the fact's own form. */
const expiryOf = <W extends z.ZodType>(when: W) => ({
  expiresAt: when.optional(),
});

/**
 * The model's code validity: how long the mail says the code works, in
 * minutes — never a time. Mail says "expires after 30 minutes"; asked for a
 * clock face, Haiku answered the date with no time on 3 of 5 identical
 * Binance codes (2026-12-02), so each was stored as expired at midnight
 * before it arrived and never shown. The expiry is the message's own date
 * plus these minutes (`storedFactOf`), so a dateless one has no spelling.
 */
const MODEL_CODE_VALIDITY = {
  validMinutes: z
    .number()
    .int()
    .positive()
    .max(7 * 24 * 60)
    .optional(),
};

/**
 * What a travel reservation is (a booking's `type`, a part's): what the
 * Trips view groups a journey from (`groupTrips`). `table` is a restaurant
 * reservation, `activity` a show, a visit or a tour.
 */
export const MAIL_TRAVEL_TYPES = [
  "flight",
  "train",
  "bus",
  "ferry",
  "car",
  "stay",
  "table",
  "activity",
  "other",
] as const;
export type MailTravelType = (typeof MAIL_TRAVEL_TYPES)[number];
const TravelTypeSchema = z.enum(MAIL_TRAVEL_TYPES);

/** The most legs one booking mail carries beside its own (a return, a connection). */
export const MAIL_BOOKING_PARTS_MAX = 6;

/**
 * A stored or given booking's type: optional, so a booking stored before
 * trips (2026-12-11) still parses. The model always answers one
 * (`MODEL_TRAVEL_TYPE`).
 */
const OPTIONAL_TRAVEL_TYPE = TravelTypeSchema.optional();
const MODEL_TRAVEL_TYPE = TravelTypeSchema;

function factSchemaOf<
  W extends z.ZodType,
  C extends z.ZodRawShape = ReturnType<typeof expiryOf<W>>,
  T extends z.ZodType = typeof OPTIONAL_TRAVEL_TYPE,
>(when: W, codeValidity?: C, travelType?: T) {
  const type = (travelType ?? OPTIONAL_TRAVEL_TYPE) as T;
  return z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("code"),
      code: short(40),
      ...((codeValidity ?? expiryOf(when)) as C),
    }),
    z.object({
      kind: z.literal("bill"),
      title: short(120),
      amount: MoneySchema,
      dueAt: when.optional(),
      /** Paid by direct debit: nothing for the user to do. */
      autopay: z.boolean(),
    }),
    z.object({
      kind: z.literal("renewal"),
      title: short(120),
      amount: MoneySchema.optional(),
      renewsAt: when,
    }),
    z.object({
      kind: z.literal("deadline"),
      title: short(120),
      dueAt: when,
    }),
    z.object({
      kind: z.literal("event"),
      title: short(120),
      startsAt: when,
      endsAt: when.optional(),
      allDay: z.boolean(),
      place: short(160).optional(),
      /** Who invited them: the invite's ORGANIZER (its name, else its address). */
      organizer: short(120).optional(),
    }),
    z.object({
      kind: z.literal("booking"),
      title: short(120),
      startsAt: when,
      endsAt: when.optional(),
      allDay: z.boolean(),
      place: short(160).optional(),
      balanceDue: z.object({ amount: MoneySchema, dueAt: when }).optional(),
      note: short(160).optional(),
      /** What is booked: a flight, a train, a stay, a table… */
      type,
      /** The flight's or train's number as written ("TP 446"). */
      number: short(20).optional(),
      /** The booking reference as written ("K7QX2M"). */
      reference: short(40).optional(),
      /** A leg's start and end, as English city names ("Lisbon"). */
      from: short(80).optional(),
      to: short(80).optional(),
      /** Where a stay, a table or an activity is, as an English city name. */
      city: short(80).optional(),
      /** The start the mail says it moved from (a schedule change). */
      previousStartsAt: when.optional(),
      /**
       * The other legs the same mail books (a return flight, a
       * connection): each its own item of the trip.
       */
      parts: cappedList(
        z.object({
          type: TravelTypeSchema,
          title: short(120),
          startsAt: when,
          endsAt: when.optional(),
          place: short(160).optional(),
          from: short(80).optional(),
          to: short(80).optional(),
          city: short(80).optional(),
          number: short(20).optional(),
        }),
        { max: MAIL_BOOKING_PARTS_MAX },
      ).optional(),
    }),
    z.object({
      kind: z.literal("offer"),
      title: short(120),
      startsAt: when.optional(),
      place: short(160).optional(),
      price: short(60).optional(),
      deadline: short(60).optional(),
    }),
    z.object({
      kind: z.literal("delivery"),
      item: short(120),
      /** Who sold it: the shop or marketplace (absent: the mail does not say). */
      shop: short(60).optional(),
      carrier: short(60).optional(),
      /**
       * The shop's order number and the carrier's tracking number, as the
       * mail writes them: what ties the shop's confirmation, its shipping
       * notice and the carrier's updates into one parcel (`groupParcels`).
       */
      order: short(60).optional(),
      tracking: short(60).optional(),
      /**
       * The carrier that delivers it in the end and its own tracking
       * number, when the mail names one besides `tracking` (a shop's
       * "Tracking: YT… / Last mile: Colissimo 6A…"): the last-mile
       * carrier's mails name only its own number, so without this the
       * shop's mails and the carrier's are two parcels (WisdPi's JetKVM
       * and its Colissimo updates, thread 1a25e810c8d35aee, 2026-12-14).
       */
      lastMile: z
        .object({ carrier: short(60).optional(), tracking: short(60) })
        .optional(),
      /**
       * What the order cost, when the mail says (a shop's confirmation
       * does). Carried here so a confirmation of goods to ship is a
       * delivery at step 1 with nothing lost: with the amount only on
       * `receipt`, Haiku filed shops' order confirmations (WisdPi,
       * Shopify, decant, O'Fresh) as receipts, so no parcel showed its
       * Ordered step (thread 1a25682bb8ce29ae, 2026-12-09).
       */
      paid: MoneySchema.optional(),
      /**
       * 1 Ordered, 2 Shipped, 3 Out for delivery, 4 Delivered — for a parcel
       * left at a pickup point (`pickup`), 3 At pickup point and 4 Picked up.
       */
      step: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
      eta: when.optional(),
      /** What happened beyond its step, in a few words ("left Shenzhen", "in your letterbox"). */
      status: short(80).optional(),
      /** Left at (or bound for) a pickup point or locker: where, its pickup code, kept until when. */
      pickup: z
        .object({
          place: short(160),
          code: short(20).optional(),
          until: when.optional(),
        })
        .optional(),
      /** What the person must do for it besides picking it up, and by when. */
      todo: z
        .object({ kind: z.enum(MAIL_DELIVERY_TODOS), by: when.optional() })
        .optional(),
      /** What the mail says the person should know (what happens past a deadline). */
      note: short(160).optional(),
      /**
       * The mail claims to come from a shop or carrier whose own domain its
       * sender's address is not (a fake La Poste): never tracked as a parcel.
       */
      impostor: z.boolean().optional(),
    }),
    z.object({
      kind: z.literal("receipt"),
      amount: MoneySchema,
      text: short(120).optional(),
    }),
    z.object({
      kind: z.literal("pr"),
      repo: short(120),
      number: z.number().int().positive(),
      title: short(200),
      isIssue: z.boolean(),
      state: z.enum(["open", "changes", "approved", "merged", "closed"]),
      waitingOnYou: z.boolean(),
    }),
    z.object({
      kind: z.literal("alert"),
      title: short(120),
      text: short(300),
    }),
  ]);
}

/** A stored instant: UTC ISO text. */
const InstantSchema = z.iso.datetime();

/** A fact as stored: times are instants. */
export const MailFactSchema = factSchemaOf(InstantSchema);
export type MailFact = z.infer<typeof MailFactSchema>;

/**
 * A UTC offset, `±HH:MM` (`+02:00`, `-05:00`). The model answers the offset
 * of the zone a mail names, never the zone's name: a mail writes "12pm
 * SAST", "15:00 CEST", "3pm PT" — abbreviations no time-zone database reads
 * (ICU knows EST and CET, not SAST, CEST, PT, IST, BST). A zone name was
 * free text, so the model copied the abbreviation and the answer could never
 * become an instant: the same message failed on every try (the real Inbox's
 * AfrikaBurn ticket mail, 2026-12-01). The pattern is in the answer schema
 * Claude Code holds the model to, so a name has no spelling.
 */
const UTC_OFFSET = /^[+-](0\d|1[0-4]):[0-5]\d$/;

/**
 * A time as the mail writes it: the date, the time of day when it gives one
 * (none: a whole day), and the UTC offset of the zone the mail names (none:
 * the user's own zone).
 */
export const ModelWhenSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  offset: z.string().regex(UTC_OFFSET).optional(),
});
export type ModelWhen = z.infer<typeof ModelWhenSchema>;

/**
 * A fact as the model answers it: times as clock faces, a code's validity
 * in minutes, a booking's type always given.
 */
export const ModelFactSchema = factSchemaOf(
  ModelWhenSchema,
  MODEL_CODE_VALIDITY,
  MODEL_TRAVEL_TYPE,
);
export type ModelFact = z.infer<typeof ModelFactSchema>;

// Every kind's key is listed: a kind added to the union without its line
// here fails to compile.
const KIND_CHECK: Record<MailFact["kind"], MailFactKind> = {
  code: "code",
  bill: "bill",
  renewal: "renewal",
  deadline: "deadline",
  event: "event",
  booking: "booking",
  offer: "offer",
  delivery: "delivery",
  receipt: "receipt",
  pr: "pr",
  alert: "alert",
};
void KIND_CHECK;

/** A clock face that names no real instant (a 30 February, a 31 April). */
export class MailFactTimeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailFactTimeError";
  }
}

/** `w` as an instant: at its offset, else in `defaultZone`; no time of day is the day's start. */
export function instantOfWhen(w: ModelWhen, defaultZone: string): string {
  const [year, month, day] = w.date.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const [hour, minute] = (w.time ?? "00:00").split(":").map(Number) as [
    number,
    number,
  ];
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59
  )
    throw new MailFactTimeError(`not a clock face: ${JSON.stringify(w)}`);
  let at: Date;
  try {
    const wall = { year, month, day, hour, minute };
    at =
      w.offset === undefined
        ? wallClockToInstant(wall, defaultZone)
        : new Date(
            wallClockToInstant(wall, "UTC").getTime() - offsetMs(w.offset),
          );
  } catch (err) {
    throw new MailFactTimeError(
      `${JSON.stringify(w)}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  // A 31 April rolls over to 1 May: refused, not moved.
  if (Number.isNaN(at.getTime()))
    throw new MailFactTimeError(`not a date: ${JSON.stringify(w)}`);
  return at.toISOString();
}

/** `±HH:MM` in milliseconds east of UTC. */
function offsetMs(offset: string): number {
  const m = UTC_OFFSET.exec(offset);
  if (m === null) throw new MailFactTimeError(`not a UTC offset: ${offset}`);
  const [h, min] = offset.slice(1).split(":").map(Number) as [number, number];
  return (offset[0] === "-" ? -1 : 1) * (h * 60 + min) * 60_000;
}

/** A fact whose time fields are `W` (the model's clock faces, a given sort's days, the stored instants). */
type FactOver<W> = z.infer<ReturnType<typeof factSchemaOf<z.ZodType<W>>>>;

/**
 * `f` with every time field mapped by `t` — the one walk over the kinds'
 * time fields, so a kind's new time field is mapped wherever facts move
 * between time forms.
 */
function mapFactWhen<A, B>(f: FactOver<A>, t: (w: A) => B): FactOver<B> {
  const opt = (w: A | undefined) => (w === undefined ? undefined : t(w));
  // The same union over another time type: each branch keeps its own
  // fields and maps only the times.
  const g = f as Record<string, unknown> & { kind: MailFact["kind"] };
  const at = (k: string) => t(g[k] as A);
  const optAt = (k: string) => opt(g[k] as A | undefined);
  let out: Record<string, unknown>;
  switch (g.kind) {
    case "code":
      out = { ...g, expiresAt: optAt("expiresAt") };
      break;
    case "bill":
      out = { ...g, dueAt: optAt("dueAt") };
      break;
    case "renewal":
      out = { ...g, renewsAt: at("renewsAt") };
      break;
    case "deadline":
      out = { ...g, dueAt: at("dueAt") };
      break;
    case "event":
      out = { ...g, startsAt: at("startsAt"), endsAt: optAt("endsAt") };
      break;
    case "booking": {
      const balance = g.balanceDue as
        { amount: MailMoney; dueAt: A } | undefined;
      const parts = g.parts as { startsAt: A; endsAt?: A }[] | undefined;
      out = {
        ...g,
        startsAt: at("startsAt"),
        endsAt: optAt("endsAt"),
        previousStartsAt: optAt("previousStartsAt"),
        balanceDue:
          balance === undefined
            ? undefined
            : { amount: balance.amount, dueAt: t(balance.dueAt) },
        parts: parts?.map((p) => ({
          ...p,
          startsAt: t(p.startsAt),
          endsAt: opt(p.endsAt),
        })),
      };
      break;
    }
    case "offer":
      out = { ...g, startsAt: optAt("startsAt") };
      break;
    case "delivery": {
      const pickup = g.pickup as
        { place: string; code?: string; until?: A } | undefined;
      const todo = g.todo as { kind: MailDeliveryTodo; by?: A } | undefined;
      out = {
        ...g,
        eta: optAt("eta"),
        pickup:
          pickup === undefined
            ? undefined
            : { ...pickup, until: opt(pickup.until) },
        todo: todo === undefined ? undefined : { ...todo, by: opt(todo.by) },
      };
      break;
    }
    case "receipt":
    case "pr":
    case "alert":
      out = g;
      break;
  }
  return out as FactOver<B>;
}

/**
 * The model's fact with its clock faces turned into instants, and a code's
 * validity counted from `sentAt` (the message's date). Throws
 * {@link MailFactTimeError}.
 */
export function storedFactOf(
  f: ModelFact,
  defaultZone: string,
  sentAt: Date,
): MailFact {
  if (f.kind === "code")
    return MailFactSchema.parse({
      kind: "code",
      code: f.code,
      ...(f.validMinutes === undefined
        ? {}
        : {
            expiresAt: new Date(
              sentAt.getTime() + f.validMinutes * 60_000,
            ).toISOString(),
          }),
    });
  return storedFactFromFaces(f, defaultZone);
}

/** A fact whose times are clock faces (a code's expiry one too) as stored instants. */
function storedFactFromFaces(
  f: FactOver<ModelWhen>,
  defaultZone: string,
): MailFact {
  const out = mapFactWhen<ModelWhen, string>(f, (w) =>
    instantOfWhen(w, defaultZone),
  );
  if ("place" in out && out.place !== undefined)
    out.place = inPersonPlace(out.place);
  // Drop the `undefined`s the spreads left: the stored jsonb has no such keys.
  return MailFactSchema.parse(JSON.parse(JSON.stringify(out)));
}

/** A video service named as a whole place: somewhere one joins, never goes. */
const VIDEO_PLACE =
  /^(google meet|meet|hangouts|zoom|zoom meeting|microsoft teams|teams|whereby|cal video|cal\.com video|skype|webex|jitsi|jitsi meet|facetime|video call|video|online|phone|phone call)$/i;

/**
 * A fact's place when it is somewhere to go in person, else undefined: a
 * video call (a URL, or a service named as the whole place — "Google Meet")
 * is no place. A call's link is the card's `join` link instead, and a place
 * feeds the card's Directions (a Maps search) and the calendar's location.
 * No flaw: the place is free text read from the mail (the model's, an
 * invite's LOCATION); the prompt asks for an in-person place only, and this
 * keeps a miss off the Directions button.
 */
export function inPersonPlace(place: string): string | undefined {
  const t = place.trim();
  if (t === "" || /https?:\/\//i.test(t) || VIDEO_PLACE.test(t))
    return undefined;
  return t;
}

/**
 * A time of a GIVEN sort (`MailGivenFact`, `mail_given_sorts`): the
 * calendar day `days` after the message's own day, at `time` (none: the
 * whole day), in the user's zone when it is sorted. Relative, so mail
 * written ahead of time — the website demo's mailbox, in a snapshot whose
 * times are shifted to the visit — keeps its dates as far from the message
 * as they were written.
 */
export const GivenWhenSchema = z.object({
  days: z.number().int(),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
});
export type GivenWhen = z.infer<typeof GivenWhenSchema>;

/** A given sort's fact: its times relative to the message's day (`GivenWhen`). */
export const MailGivenFactSchema = factSchemaOf(GivenWhenSchema);
export type MailGivenFact = z.infer<typeof MailGivenFactSchema>;

/**
 * A given sort's fact as stored: each time on the day `days` after
 * `messageDate`'s own day in `zone`, at its time there. Throws
 * {@link MailFactTimeError}.
 */
export function factOfGiven(
  f: MailGivenFact,
  messageDate: Date,
  zone: string,
): MailFact {
  const day = dayIn(messageDate, zone);
  const faces = mapFactWhen<GivenWhen, ModelWhen>(f, (w) => ({
    date: addDays(day, w.days),
    ...(w.time === undefined ? {} : { time: w.time }),
  }));
  return storedFactFromFaces(faces, zone);
}

/**
 * A journey of the reader's own a mail is about (`mail_message_sorts.journey`):
 * the destination and its days when the mail says them. Set on ANY mail —
 * a friend's "see you in Lisbon on the 14th" as much as a hotel's — so the
 * people's mail about a trip joins it (`groupTrips`), not only its bookings.
 * Days, never instants: a journey is whole days somewhere.
 */
function journeySchemaOf<D extends z.ZodType>(day: D) {
  return z.object({
    /** The destination as an English city (or region, country) name. */
    place: short(80),
    startsOn: day.optional(),
    endsOn: day.optional(),
  });
}

/** A calendar day, `YYYY-MM-DD`. */
const DaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** A journey as the model answers it and as stored: calendar days. */
export const JourneySchema = journeySchemaOf(DaySchema);
export type MailJourney = z.infer<typeof JourneySchema>;

/** A given sort's journey: its days relative to the message's day, as `GivenWhen` without a time. */
export const GivenJourneySchema = journeySchemaOf(
  z.object({ days: z.number().int() }),
);
export type MailGivenJourney = z.infer<typeof GivenJourneySchema>;

/** A given journey as stored: each day `days` after `messageDate`'s own day in `zone`. */
export function journeyOfGiven(
  j: MailGivenJourney,
  messageDate: Date,
  zone: string,
): MailJourney {
  const day = dayIn(messageDate, zone);
  return JourneySchema.parse({
    place: j.place,
    ...(j.startsOn === undefined
      ? {}
      : { startsOn: addDays(day, j.startsOn.days) }),
    ...(j.endsOn === undefined ? {} : { endsOn: addDays(day, j.endsOn.days) }),
  });
}

/** `at`'s calendar day in `zone`, `YYYY-MM-DD`. */
function dayIn(at: Date, zone: string): string {
  const { year, month, day } = zoneWallClock(at, zone);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${year}-${two(month)}-${two(day)}`;
}

/** `day` (`YYYY-MM-DD`) plus `n` calendar days. */
function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * When a fact happens (design §1.5: `fact.startsAt ?? fact.dueAt ??
 * fact.expiresAt`, plus a renewal's date and a delivery's ETA). Null: an
 * undated fact. An offer's date is not one (Upcoming leaves offers out).
 */
export function factWhen(f: MailFact): Date | null {
  switch (f.kind) {
    case "code":
      return f.expiresAt === undefined ? null : new Date(f.expiresAt);
    case "bill":
      return f.dueAt === undefined ? null : new Date(f.dueAt);
    case "renewal":
      return new Date(f.renewsAt);
    case "deadline":
      return new Date(f.dueAt);
    case "event":
    case "booking":
      return new Date(f.startsAt);
    case "delivery":
      return f.eta === undefined ? null : new Date(f.eta);
    case "offer":
    case "receipt":
    case "pr":
    case "alert":
      return null;
  }
}

/** Until when a message needs you because of its fact: a code until it expires. Null: no end. */
export function factNeedsUntil(f: MailFact): Date | null {
  return f.kind === "code" && f.expiresAt !== undefined
    ? new Date(f.expiresAt)
    : null;
}

/** What a card's link does (design §4); the url is always the message's own. */
export const MAIL_LINK_ACTIONS = [
  "join",
  "track",
  "open",
  "book",
  "manage",
  "check",
] as const;
export type MailLinkAction = (typeof MAIL_LINK_ACTIONS)[number];

/** At most this many links on a card. */
export const MAIL_FACT_LINKS_MAX = 4;

export const MailFactLinkSchema = z.object({
  action: z.enum(MAIL_LINK_ACTIONS),
  url: z.url({ protocol: /^https$/ }),
});
export type MailFactLink = z.infer<typeof MailFactLinkSchema>;

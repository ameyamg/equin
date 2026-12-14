import { z } from "zod";
import { nullable } from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import {
  liveCollection,
  liveValue,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { MAIL_DELIVERY_TODOS, type MailFact, type MailFactLink } from "./fact";

// Deliveries (the prototype's `parcelsView`): one row per PARCEL, never per
// mail. A parcel is read out of every sorted mail whose delivery fact names
// the same order or tracking number — the shop's order confirmation, its
// shipping notice, the carrier's updates — merged here (`groupParcels`,
// pure). What a parcel asks of the user now and which section it sits in
// (`parcelState`) is a function of the clock, so the browser decides it.

export type MailDeliveryFact = Extract<MailFact, { kind: "delivery" }>;

/** One sorted mail carrying a delivery fact, as the parcels are merged from. */
export type ParcelMail = {
  messageId: string;
  threadId: string;
  /** The message's date: the event's time on the parcel's timeline. */
  sentAt: Date;
  /** Who sent it (a name, else the address); null: not known (the thread left the cache). */
  from: string | null;
  /** The sender's address; null: not known (the thread left the cache). */
  address: string | null;
  /** Its thread's subject; null: not known (the thread left the cache). */
  subject: string | null;
  fact: MailDeliveryFact;
  /**
   * Its sender is not confirmed: the model marked it an impostor
   * (`fact.impostor`) and the user has not said its sender is genuine
   * (`mail_trusted_senders`). It still joins its parcel, but never gives it
   * a link, a to-do or a pickup point.
   */
  suspicious: boolean;
  /** The card's links the model picked from this message. */
  links: readonly MailFactLink[];
};

/** A parcel's identifier: `t:` a tracking number, `o:` an order number. */
export type ParcelKey = `t:${string}` | `o:${string}`;

/** The shortest number taken as an identifier (shorter: a quantity, not an id). */
const ID_MIN_LENGTH = 4;

/** An order or tracking number as compared: letters and digits only, upper case. */
function normalizedId(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  const id = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return id.length >= ID_MIN_LENGTH ? id : null;
}

/** The identifiers a delivery fact names: its tracking numbers (the last mile's too) and its order number. */
export function parcelKeysOf(fact: MailDeliveryFact): ParcelKey[] {
  const keys: ParcelKey[] = [];
  for (const raw of [fact.tracking, fact.lastMile?.tracking]) {
    const tracking = normalizedId(raw);
    if (tracking !== null && !keys.includes(`t:${tracking}`))
      keys.push(`t:${tracking}`);
  }
  const order = normalizedId(fact.order);
  if (order !== null) keys.push(`o:${order}`);
  return keys;
}

const InstantText = z.iso.datetime();

const ParcelEventSchema = z.object({
  messageId: z.string(),
  threadId: z.string(),
  /** When the mail came. */
  at: InstantText,
  step: z.number().int().min(1).max(4),
  status: z.string().nullable(),
  from: z.string().nullable(),
  /** Its sender is not confirmed (see {@link ParcelMail.suspicious}). */
  suspicious: z.boolean(),
});
export type ParcelEvent = z.infer<typeof ParcelEventSchema>;

/** The parcel's mails on its timeline: a few per parcel. */
export const PARCEL_EVENTS_MAX = 40;

export const ParcelDetailSchema = z.object({
  /**
   * Everything that names the parcel: its order and tracking numbers and its
   * mails' ids (`m:<message id>`) — what a Clear records, so the parcel stays
   * cleared whichever of its mails defines it.
   */
  keys: cappedList(z.string(), { max: PARCEL_EVENTS_MAX + 2 }),
  /**
   * Every one of its mails is from a sender Mail could not confirm: the
   * parcel sits in its own section (Check the sender) until the user says a
   * sender is genuine, or a confirmed mail names the same number.
   */
  suspicious: z.boolean(),
  /** The furthest step any of its mails reached. */
  step: z.number().int().min(1).max(4),
  /** Left at a pickup point or locker: its steps are Ordered, Shipped, At pickup point, Picked up. */
  relay: z.boolean(),
  pickup: z
    .object({
      place: z.string(),
      code: z.string().nullable(),
      until: InstantText.nullable(),
    })
    .nullable(),
  todo: z
    .object({ kind: z.enum(MAIL_DELIVERY_TODOS), by: InstantText.nullable() })
    .nullable(),
  note: z.string().nullable(),
  /** The newest "track" link its mails offer. */
  trackUrl: z.string().nullable(),
  /** The link that does its to-do (the to-do's mail's "manage" or "open" link). */
  todoUrl: z.string().nullable(),
  /** Its mails, oldest first. */
  events: cappedList(ParcelEventSchema, { max: PARCEL_EVENTS_MAX }),
});
export type ParcelDetail = z.infer<typeof ParcelDetailSchema>;

/**
 * `mail.parcels`: the parcels in the account's sorted mail, merged from
 * their mails (a suspicious one's too, flagged). Served
 * external by `mail/sorting`, re-read on every change the Mail cache
 * announces and on a Clear.
 */
export const mailParcels = liveCollection("mail.parcels", {
  fields: {
    item: textField({ label: "Item", primary: true }),
    shop: nullable(textField({ label: "Shop" })),
    carrier: nullable(textField({ label: "Carrier" })),
    tracking: nullable(textField({ label: "Tracking number" })),
    order: nullable(textField({ label: "Order number" })),
    /** When it should arrive (the newest mail's word). */
    eta: nullable(dateField({ label: "Arrives" })),
    /** Its newest mail. */
    lastAt: dateField({ label: "Last news" }),
  },
  carry: {
    fields: {
      /** `p:` its first mail's message id: stable as its later mails come. */
      id: textField(),
      detail: jsonField({ schema: ParcelDetailSchema }),
    },
  },
  id: "id",
  all: {
    orderBy: [["lastAt", "desc"]],
    unbounded: {
      reason:
        "the parcels in progress and those delivered in the last weeks: a few a week, never backfilled",
      budget: 300,
    },
  },
});

/**
 * `mail.parcel-names`: how each parcel with mail still in the Inbox is
 * named — the Inbox's parcel bundle rows (`p:<id>` fold values). Unlike
 * {@link mailParcels} it keeps a parcel the user cleared off Deliveries, or
 * one Deliveries no longer keeps: in the Inbox a parcel is there as long as
 * its mail is.
 */
export const mailParcelNames = liveCollection("mail.parcel-names", {
  fields: {
    item: textField({ label: "Item", primary: true }),
    shop: nullable(textField({ label: "Shop" })),
    carrier: nullable(textField({ label: "Carrier" })),
    lastAt: dateField({ label: "Last news" }),
  },
  carry: { fields: { id: textField() } },
  id: "id",
  all: {
    orderBy: [["lastAt", "desc"]],
    unbounded: {
      reason:
        "the parcels with a mail still in the Inbox: a few a week, each gone once its mail is Done",
      budget: 1000,
    },
  },
});

/** A parcel's name: a row of {@link mailParcelNames}. */
export type MailParcelNameRow =
  typeof mailParcelNames extends LiveRowsCollection<infer R> ? R : never;

/** One parcel: a row of {@link mailParcels}. */
export type MailParcelRow =
  typeof mailParcels extends LiveRowsCollection<infer R> ? R : never;

function lastDefined<T>(
  mails: readonly ParcelMail[],
  pick: (m: ParcelMail) => T | undefined,
): T | undefined {
  for (let i = mails.length - 1; i >= 0; i--) {
    const v = pick(mails[i]!);
    if (v !== undefined) return v;
  }
  return undefined;
}

function firstDefined<T>(
  mails: readonly ParcelMail[],
  pick: (m: ParcelMail) => T | undefined,
): T | undefined {
  for (const m of mails) {
    const v = pick(m);
    if (v !== undefined) return v;
  }
  return undefined;
}

/**
 * One parcel from its mails, oldest first. A suspicious mail tells where the
 * parcel is (its item, step, ETA, status) but never what to do: its links,
 * to-do and pickup point are left out — what a fake carrier mail asks for
 * (a fee, a link) is the scam.
 */
function parcelOf(mails: readonly ParcelMail[]): MailParcelRow {
  const confirmed = mails.filter((m) => !m.suspicious);
  // What the parcel is called: a confirmed mail's word when one says it.
  const naming = confirmed.length > 0 ? confirmed : mails;
  const keys = new Set<string>();
  for (const m of mails) for (const k of parcelKeysOf(m.fact)) keys.add(k);
  for (const m of mails) keys.add(`m:${m.messageId}`);
  const pickupMail = lastDefined(confirmed, (m) =>
    m.fact.pickup === undefined ? undefined : m,
  );
  const todoMail = lastDefined(confirmed, (m) =>
    m.fact.todo === undefined ? undefined : m,
  );
  const eta = lastDefined(mails, (m) => m.fact.eta);
  const link = (m: ParcelMail | undefined, ...actions: string[]) => {
    if (m === undefined) return undefined;
    for (const a of actions) {
      const l = m.links.find((x) => x.action === a);
      if (l !== undefined) return l.url;
    }
    return undefined;
  };
  return {
    id: parcelIdOf(mails),
    item: naming[0]!.fact.item,
    shop: firstDefined(naming, (m) => m.fact.shop) ?? null,
    carrier: lastDefined(mails, (m) => m.fact.carrier) ?? null,
    tracking: lastDefined(mails, (m) => m.fact.tracking) ?? null,
    order: firstDefined(mails, (m) => m.fact.order) ?? null,
    eta: eta === undefined ? null : new Date(eta),
    lastAt: mails[mails.length - 1]!.sentAt,
    detail: {
      keys: [...keys].slice(0, PARCEL_EVENTS_MAX + 2),
      suspicious: confirmed.length === 0,
      step: Math.max(...mails.map((m) => m.fact.step)),
      relay: pickupMail !== undefined,
      pickup:
        pickupMail === undefined
          ? null
          : {
              place: pickupMail.fact.pickup!.place,
              code: lastDefined(confirmed, (m) => m.fact.pickup?.code) ?? null,
              until: pickupMail.fact.pickup!.until ?? null,
            },
      todo:
        todoMail === undefined
          ? null
          : {
              kind: todoMail.fact.todo!.kind,
              by: todoMail.fact.todo!.by ?? null,
            },
      note: lastDefined(mails, (m) => m.fact.note) ?? null,
      trackUrl: lastDefined(confirmed, (m) => link(m, "track")) ?? null,
      todoUrl: link(todoMail, "manage", "open") ?? null,
      events: mails.slice(-PARCEL_EVENTS_MAX).map((m) => ({
        messageId: m.messageId,
        threadId: m.threadId,
        at: m.sentAt.toISOString(),
        step: m.fact.step,
        status: m.fact.status ?? null,
        from: m.from,
        suspicious: m.suspicious,
      })),
    },
  };
}

const byDate = (a: ParcelMail, b: ParcelMail) =>
  a.sentAt.getTime() - b.sentAt.getTime() ||
  (a.messageId < b.messageId ? -1 : a.messageId > b.messageId ? 1 : 0);

/**
 * The parcels `mails` make: mails that share an order or a tracking number
 * (directly or through another mail — an order confirmation names the order,
 * the shipping notice the order and the tracking number, the carrier the
 * tracking number) are one parcel; a mail naming neither is a parcel of its
 * own. Never by subject or sender. A suspicious mail (`suspicious`) joins
 * its parcel like any other — sharing a number with a confirmed mail is a
 * good sign it is genuine — and a parcel only suspicious mails make is
 * flagged (`detail.suspicious`). Newest first. Pure.
 */
export function groupParcels(mails: readonly ParcelMail[]): MailParcelRow[] {
  return parcelGroups(mails)
    .map(parcelOf)
    .sort(
      (a, b) =>
        b.lastAt.getTime() - a.lastAt.getTime() ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

/** A parcel's id: `p:` its oldest mail's message id. */
function parcelIdOf(oldestFirst: readonly ParcelMail[]): string {
  return `${PARCEL_ID_PREFIX}${oldestFirst[0]!.messageId}`;
}

/** What a parcel's id starts with: a fold value that is a parcel (the Inbox's parcel bundles). */
export const PARCEL_ID_PREFIX = "p:";

/** Whether a fold value is a parcel's id (`p:…`), not a bundle's. */
export function isParcelId(value: string): boolean {
  return value.startsWith(PARCEL_ID_PREFIX);
}

/**
 * Which parcel each thread's mail belongs to, by thread id: the parcels
 * `mails` make ({@link groupParcels}' grouping and ids). A thread with mail
 * in two parcels is its newest delivery mail's. Pure.
 */
export function threadParcels(
  mails: readonly ParcelMail[],
): Map<string, string> {
  const newest = new Map<string, { at: number; parcel: string }>();
  for (const g of parcelGroups(mails)) {
    const parcel = parcelIdOf(g);
    for (const m of g) {
      const at = m.sentAt.getTime();
      const seen = newest.get(m.threadId);
      if (seen === undefined || at >= seen.at)
        newest.set(m.threadId, { at, parcel });
    }
  }
  return new Map([...newest].map(([t, v]) => [t, v.parcel]));
}

/** The mails of each parcel, oldest first (union-find over their keys). */
function parcelGroups(mails: readonly ParcelMail[]): ParcelMail[][] {
  // Union-find over the mails, joined through the keys they share.
  const parent = mails.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const owner = new Map<string, number>();
  mails.forEach((m, i) => {
    for (const k of parcelKeysOf(m.fact)) {
      const seen = owner.get(k);
      if (seen === undefined) owner.set(k, i);
      else parent[root(i)] = root(seen);
    }
  });
  const groups = new Map<number, ParcelMail[]>();
  mails.forEach((m, i) => {
    const r = root(i);
    const g = groups.get(r);
    if (g === undefined) groups.set(r, [m]);
    else g.push(m);
  });
  return [...groups.values()].map((g) => [...g].sort(byDate));
}

/**
 * A delivery mail whose sender is not confirmed: the model found its
 * sender's address is not the own domain of the shop or carrier it claims,
 * and the user has not said the sender is genuine.
 */
export const SuspiciousDeliverySchema = z.object({
  messageId: z.string(),
  threadId: z.string(),
  /** Who sent it (a name, else the address); null: not known. */
  from: z.string().nullable(),
  /** The sender's address; null: not known. */
  address: z.string().nullable(),
  /** Its thread's subject; null: not known. */
  subject: z.string().nullable(),
  /** The parcel it names (the fact's item). */
  item: z.string(),
  /** Who it claims to be: the carrier, else the shop; null: it names neither. */
  claims: z.string().nullable(),
  /** When it came. */
  at: InstantText,
});
export type SuspiciousDelivery = z.infer<typeof SuspiciousDeliverySchema>;

export const SUSPICIOUS_DELIVERIES_MAX = 20;

/** The suspicious delivery mails, newest first (at most {@link SUSPICIOUS_DELIVERIES_MAX}). Pure. */
export function suspiciousDeliveries(
  mails: readonly ParcelMail[],
): SuspiciousDelivery[] {
  return mails
    .filter((m) => m.suspicious)
    .sort((a, b) => byDate(b, a))
    .slice(0, SUSPICIOUS_DELIVERIES_MAX)
    .map((m) => ({
      messageId: m.messageId,
      threadId: m.threadId,
      from: m.from,
      address: m.address,
      subject: m.subject,
      item: m.fact.item,
      claims: m.fact.carrier ?? m.fact.shop ?? null,
      at: m.sentAt.toISOString(),
    }));
}

/**
 * `mail.deliveries-suspicious`: the suspicious delivery mails (the model
 * says the sender is not who it claims, and the user has not said
 * otherwise) — who sent each and who it claims to be, for the warning its
 * reader card and its open parcel show beside Sender is genuine.
 */
export const mailSuspiciousDeliveries = liveValue(
  "mail.deliveries-suspicious",
  {
    schema: z.object({
      mails: cappedList(SuspiciousDeliverySchema, {
        max: SUSPICIOUS_DELIVERIES_MAX,
      }),
    }),
  },
);

/** What a Clear wrote: the parcel's keys, cleared for its account. */
export const ParcelClearUndoSchema = z.object({
  accountId: z.string().min(1),
  keys: cappedList(z.string().min(1), { max: PARCEL_EVENTS_MAX + 2 }),
});
export type ParcelClearUndo = z.infer<typeof ParcelClearUndoSchema>;

/** Clears a parcel (delivered or not) off Deliveries, answered with its undo. */
export const clearMailParcel = defineEndpoint({
  route: "POST /api/mail/sorting/parcels/clear",
  body: z.object({ parcelId: z.string().min(1) }),
  response: z.object({ undo: ParcelClearUndoSchema }),
});

/** Undoes a Clear: the keys it wrote are cleared no more, the parcel is back. */
export const undoClearMailParcel = defineEndpoint({
  route: "POST /api/mail/sorting/parcels/clear/undo",
  body: ParcelClearUndoSchema,
});

/**
 * What a Sender is genuine wrote: the sender key now trusted, for its
 * account — its undo deletes exactly that.
 */
export const MailSenderTrustUndoSchema = z.object({
  accountId: z.string().min(1),
  senderKey: z.string().min(1),
});
export type MailSenderTrustUndo = z.infer<typeof MailSenderTrustUndoSchema>;

/**
 * Sender is genuine: the sender of a suspicious delivery mail is trusted
 * (`mail_trusted_senders`), so every delivery mail it sent — past and to
 * come — is tracked as a parcel. Answered with its undo.
 */
export const trustMailSender = defineEndpoint({
  route: "POST /api/mail/sorting/senders/trust",
  body: z.object({ messageId: z.string().min(1) }),
  response: z.object({ undo: MailSenderTrustUndoSchema }),
});

/** Undoes a Sender is genuine: the sender is trusted no more. */
export const undoTrustMailSender = defineEndpoint({
  route: "POST /api/mail/sorting/senders/trust/undo",
  body: MailSenderTrustUndoSchema,
});

// ── what a parcel asks now: decided against the clock, in the browser ──

/** Deliveries' sections, in order (the prototype's `PSEC`, and `check`: only suspicious mails). */
export const PARCEL_SECTIONS = [
  "need",
  "today",
  "way",
  "late",
  "check",
  "gone",
] as const;
export type ParcelSection = (typeof PARCEL_SECTIONS)[number];

/** What a parcel needs of the user: pick it up, or its mails' to-do. */
export type ParcelTodo = {
  kind: "pickup" | (typeof MAIL_DELIVERY_TODOS)[number];
  by: Date | null;
};

export type ParcelState = {
  section: ParcelSection;
  /** Open while it needs the user (section `need`). */
  todo: ParcelTodo | null;
};

function dayStart(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** The to-do still open at `now`: one a later step has done, or whose day is past, is not. */
function openTodo(
  p: Pick<MailParcelRow, "detail">,
  now: Date,
): ParcelTodo | null {
  const { step, relay, pickup, todo } = p.detail;
  const today = dayStart(now);
  const by = (iso: string | null) => (iso === null ? null : new Date(iso));
  if (relay && step === 3 && pickup !== null) {
    const until = by(pickup.until);
    if (until === null || dayStart(until) >= today)
      return { kind: "pickup", by: until };
  }
  if (todo === null) return null;
  const todoBy = by(todo.by);
  const open =
    todo.kind === "slot"
      ? step < 3
      : todo.kind === "pay"
        ? step < 4
        : step === 4 && (todoBy === null || dayStart(todoBy) >= today);
  return open ? { kind: todo.kind, by: todoBy } : null;
}

/**
 * Where a parcel stands at `now` (the browser's day): only suspicious mails
 * tell of it (check the sender); it needs the user (a pickup, a slot, a fee,
 * a receipt to confirm); delivered; due today (its ETA, or out for
 * delivery); late (its ETA's day is past with no delivery); on its way. Pure.
 */
export function parcelState(
  p: Pick<MailParcelRow, "detail" | "eta">,
  now: Date,
): ParcelState {
  if (p.detail.suspicious) return { section: "check", todo: null };
  const todo = openTodo(p, now);
  if (todo !== null) return { section: "need", todo };
  if (p.detail.step === 4) return { section: "gone", todo: null };
  if (p.eta !== null) {
    const day = dayStart(p.eta);
    const today = dayStart(now);
    if (day < today) return { section: "late", todo: null };
    if (day === today) return { section: "today", todo: null };
  }
  if (p.detail.step === 3 && !p.detail.relay)
    return { section: "today", todo: null };
  return { section: "way", todo: null };
}

/**
 * In progress (counted beside Deliveries): not delivered, or delivered and
 * still needing the user — and not only told of by suspicious mails.
 */
export function parcelInProgress(
  p: Pick<MailParcelRow, "detail" | "eta">,
  now: Date,
): boolean {
  const { section } = parcelState(p, now);
  return section !== "gone" && section !== "check";
}

/**
 * What orders a parcel within its section: the day its to-do is due, else
 * its ETA, else (none) last; a delivered or suspicious one by when it came.
 */
export function parcelDue(
  p: Pick<MailParcelRow, "detail" | "eta" | "lastAt">,
  state: ParcelState,
): Date | null {
  if (state.section === "gone" || state.section === "check") return p.lastAt;
  return state.todo?.by ?? p.eta;
}

/** How long a parcel stays served after its last mail: delivered, then in progress. */
export const PARCEL_KEEP_DELIVERED_MS = 30 * 86_400_000;
export const PARCEL_KEEP_MS = 90 * 86_400_000;

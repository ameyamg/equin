import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";
import type {
  MailFact,
  MailMoney,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

// What a thread row says of its fact (Mail v2 design §4, the prototype's
// `factChip`), in plain grey: only what needs the user, or a plain date or
// amount — a code that still works, money due, a deadline, when an invitation or
// one's own booking is (and its balance due), how far a parcel has got,
// what a receipt cost, a pull request waiting on the user. Prices and
// deadlines of offers, renewals, alerts and states for information say
// nothing here (the reader's card does). Pure: the clock and the formatter
// come in.

/** The four steps of a delivery, in order (`fact.step` is 1-based). */
export const DELIVERY_STEPS = [
  "Ordered",
  "Shipped",
  "Out for delivery",
  "Delivered",
] as const;

/** The four steps of a parcel left at a pickup point or locker (`fact.pickup`). */
export const RELAY_STEPS = [
  "Ordered",
  "Shipped",
  "At pickup point",
  "Picked up",
] as const;

/** A parcel's four step labels: a pickup point's (`relay`), else a home delivery's. */
export function deliveryStepsOf(
  relay: boolean,
): readonly [string, string, string, string] {
  return relay ? RELAY_STEPS : DELIVERY_STEPS;
}

/** One grey mark on a row. */
export type FactMark =
  | {
      kind: "text";
      text: string;
      /** The amount itself (bold). */
      strong?: true;
      /** A code (monospace). */
      mono?: true;
      title?: string;
    }
  | { kind: "steps"; step: 1 | 2 | 3 | 4; label: string }
  /** A Copy button for a code. */
  | { kind: "copy"; code: string };

/** An amount as the user reads it: "€84.20", an overdraft "-€84.20". */
export function money(m: MailMoney): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: m.currency,
  }).format(m.amount);
}

const DAY_MS = 86_400_000;

function dayStart(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** A day as a row says it: "Sat 6 Dec". */
export function dayText(at: Date, now: Date, fmt: DateFormatter): string {
  return fmt.date(at, { weekday: "short", now });
}

/**
 * When an invitation or a booking is, as a row says it: "Sat 6 Dec, 19:30";
 * a whole day "Sat 6 Dec"; days apart "Sat 6 Dec – Tue 9 Dec".
 */
export function whenText(
  fact: Extract<MailFact, { kind: "event" | "booking" }>,
  now: Date,
  fmt: DateFormatter,
): string {
  const start = new Date(fact.startsAt);
  const end = fact.endsAt === undefined ? null : new Date(fact.endsAt);
  if (end !== null && dayStart(end) !== dayStart(start))
    return `${dayText(start, now, fmt)} – ${dayText(end, now, fmt)}`;
  const day = dayText(start, now, fmt);
  return fact.allDay ? day : `${day}, ${fmt.time(start)}`;
}

/** How long a code still works: "8 min left", "3 h left", "until Sat 6 Dec". */
export function timeLeft(
  expiresAt: Date,
  now: Date,
  fmt: DateFormatter,
): string {
  const ms = expiresAt.getTime() - now.getTime();
  const min = Math.max(1, Math.ceil(ms / 60_000));
  if (min < 60) return `${min} min left`;
  if (ms < 2 * DAY_MS) return `${Math.round(ms / 3_600_000)} h left`;
  return `until ${dayText(expiresAt, now, fmt)}`;
}

/**
 * A code still works: it has not expired. Whether its thread needs the user
 * is the model's guess and says nothing of it — a code it marked as not
 * needing them must still be there to copy.
 */
export function codeValid(
  fact: Extract<MailFact, { kind: "code" }>,
  now: Date,
): boolean {
  return fact.expiresAt === undefined || new Date(fact.expiresAt) > now;
}

/** What a thread row shows of `fact` (none: an empty list). */
export function rowFactMarks(
  fact: MailFact,
  now: Date,
  fmt: DateFormatter,
): FactMark[] {
  switch (fact.kind) {
    case "code": {
      if (!codeValid(fact, now)) return [];
      const marks: FactMark[] = [{ kind: "text", text: fact.code, mono: true }];
      if (fact.expiresAt !== undefined)
        marks.push({
          kind: "text",
          text: timeLeft(new Date(fact.expiresAt), now, fmt),
        });
      marks.push({ kind: "copy", code: fact.code });
      return marks;
    }
    case "bill": {
      if (fact.autopay) return [];
      const marks: FactMark[] = [
        { kind: "text", text: money(fact.amount), strong: true },
      ];
      if (fact.dueAt !== undefined) {
        const due = new Date(fact.dueAt);
        marks.push({
          kind: "text",
          text:
            dayStart(due) < dayStart(now)
              ? `Overdue since ${dayText(due, now, fmt)}`
              : `Due ${dayText(due, now, fmt)}`,
        });
      }
      return marks;
    }
    case "deadline":
      return [
        {
          kind: "text",
          text: `By ${dayText(new Date(fact.dueAt), now, fmt)}`,
          title: fact.title,
        },
      ];
    case "event":
      return [{ kind: "text", text: whenText(fact, now, fmt) }];
    case "booking": {
      const marks: FactMark[] = [
        { kind: "text", text: whenText(fact, now, fmt) },
      ];
      if (fact.balanceDue !== undefined)
        marks.push({
          kind: "text",
          text: `${money(fact.balanceDue.amount)} due ${dayText(new Date(fact.balanceDue.dueAt), now, fmt)}`,
        });
      return marks;
    }
    case "delivery":
      return [
        {
          kind: "steps",
          step: fact.step,
          label:
            fact.step >= 4
              ? deliveryStepsOf(fact.pickup !== undefined)[3]
              : fact.eta !== undefined
                ? `Arrives ${dayText(new Date(fact.eta), now, fmt)}`
                : deliveryStepsOf(fact.pickup !== undefined)[fact.step - 1]!,
        },
      ];
    case "receipt":
      return [{ kind: "text", text: money(fact.amount) }];
    case "pr":
      if (!fact.waitingOnYou || fact.isIssue) return [];
      return [
        {
          kind: "text",
          text:
            fact.state === "changes" ? "Changes requested" : "Waiting on you",
        },
      ];
    case "renewal":
    case "offer":
    case "alert":
      return [];
  }
}

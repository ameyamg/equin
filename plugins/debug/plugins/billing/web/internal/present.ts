import {
  formatMoney,
  meterState,
  meterStatus,
  totalsByCurrency,
  type MeterKind,
  type MeterRow,
  type MeterSource,
  type MeterState,
  type MeterStatus,
  type Money,
  type Reading,
} from "@plugins/integrations/plugins/billing/core";
import type { StatusTone } from "@plugins/primitives/plugins/css/plugins/badge/core";
import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";

/** One meter as the page shows it: its row, and where it stands at the page's clock. */
export interface BillingItem {
  row: MeterRow;
  state: MeterState;
  status: MeterStatus;
}

export function billingItems(
  rows: readonly MeterRow[],
  now: Date,
): BillingItem[] {
  return rows.map((row) => {
    const state = meterState(row, now);
    return { row, state, status: meterStatus(state) };
  });
}

/** Each kind's name, as the page's views and rows say it. */
export const KIND_LABEL: Record<MeterKind, string> = {
  plan: "Subscription",
  balance: "Credit",
  quota: "Free tier",
  spend: "Spend",
};

/** How a meter's value is known, in words. */
export const SOURCE_LABEL: Record<MeterSource, string> = {
  counted: "Counted by equin",
  live: "Live",
  manual: "Entered by you",
};

export const SOURCE_HINT: Record<MeterSource, string> = {
  counted:
    "equin counts its own calls; the provider has no usage API for this.",
  live: "Read from the provider's API.",
  manual: "The provider has no API for this. Typed in by you.",
};

/** A status's words and tone: the row's badge, the health row's state. */
export const STATUS_LABEL: Record<MeterStatus, string> = {
  limit: "At its limit",
  warn: "Near its limit",
  missing: "Not entered yet",
  ok: "Fine",
};

export const STATUS_TONE: Record<MeterStatus, StatusTone> = {
  limit: "failed",
  warn: "attention",
  missing: "attention",
  ok: "success",
};

/** The meter bar's tone for a status. */
export function meterTone(
  status: MeterStatus,
): "default" | "warning" | "destructive" {
  return status === "limit"
    ? "destructive"
    : status === "warn"
      ? "warning"
      : "default";
}

export const num = (n: number): string =>
  n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Several amounts in their own currencies: `€31.10 · $428.50`, never converted. */
export function formatTotals(amounts: readonly Money[]): string | null {
  const totals = totalsByCurrency(amounts);
  return totals.length === 0 ? null : totals.map(formatMoney).join(" · ");
}

/** A date the way the page writes when something resets, renews or expires. */
export function formatDay(
  dates: DateFormatter,
  iso: string,
  now: Date,
): string {
  const d = new Date(iso);
  // Within a day and a half, the hour matters (a daily quota's reset).
  const soon = Math.abs(d.getTime() - now.getTime()) < 36 * 3600 * 1000;
  return soon ? dates.dateTime(d, { now }) : dates.date(d, { now });
}

/** The reading in one line, for search and the row's plain value. */
export function readingText(reading: Reading): string {
  switch (reading.kind) {
    case "quota":
      return `${num(reading.used)} / ${num(reading.limit)} ${reading.unit}`;
    case "plan":
      return `${formatMoney(reading.price)} / ${reading.per}`;
    case "balance":
      return `${formatMoney(reading.left)} left of ${formatMoney(reading.total)}`;
    case "spend":
      return reading.budget === null
        ? formatMoney(reading.amount)
        : `${formatMoney(reading.amount)} of ${formatMoney(reading.budget)}`;
    default:
      return reading satisfies never;
  }
}

/** When the reading next changes by itself: resets, renews, expires — or `null`. */
export function readingWhen(
  reading: Reading,
): { verb: string; at: string } | null {
  switch (reading.kind) {
    case "quota":
      return reading.resetsAt === null
        ? null
        : { verb: "Resets", at: reading.resetsAt };
    case "plan":
      return reading.renewsAt === null
        ? null
        : { verb: "Renews", at: reading.renewsAt };
    case "balance":
      return reading.expiresAt === null
        ? null
        : { verb: "Expires", at: reading.expiresAt };
    case "spend":
      return null;
    default:
      return reading satisfies never;
  }
}

/** A plan's price per month (a yearly plan's twelfth), for the subscriptions total. */
export function monthlyPrice(price: Money, per: "month" | "year"): Money {
  return per === "month"
    ? price
    : { currency: price.currency, micros: Math.round(price.micros / 12) };
}

/** The strip above the list: what the whole set adds up to, per currency. */
export interface BillingSummary {
  /** Subscriptions per month, `null` when none has a value. */
  subscriptions: string | null;
  /** The plan renewing next. */
  nextRenewal: { label: string; at: string } | null;
  credits: string | null;
  creditCount: number;
  spend: string | null;
  /** Items needing a look, worst first. */
  attention: BillingItem[];
}

const STATUS_RANK: Record<MeterStatus, number> = {
  limit: 0,
  warn: 1,
  missing: 2,
  ok: 3,
};

/** The worst status of a set (`ok` for none). */
export function worstStatus(items: readonly BillingItem[]): MeterStatus {
  return items.reduce<MeterStatus>(
    (w, i) => (STATUS_RANK[i.status] < STATUS_RANK[w] ? i.status : w),
    "ok",
  );
}

export function summarize(
  items: readonly BillingItem[],
  now: Date,
): BillingSummary {
  const readings = items.flatMap((i) =>
    i.state.kind === "reading" ? [{ item: i, reading: i.state.reading }] : [],
  );
  const plans = readings.flatMap(({ item, reading }) =>
    reading.kind === "plan" ? [{ item, reading }] : [],
  );
  const credits = readings.flatMap(({ reading }) =>
    reading.kind === "balance" ? [reading.left] : [],
  );
  const next = plans
    // A renewal date already passed is stale (the user has not typed the
    // next one), never the "next" renewal.
    .filter(
      (p) =>
        p.reading.renewsAt !== null &&
        new Date(p.reading.renewsAt).getTime() > now.getTime(),
    )
    .sort((a, b) => a.reading.renewsAt!.localeCompare(b.reading.renewsAt!))[0];
  return {
    subscriptions: formatTotals(
      plans.map((p) => monthlyPrice(p.reading.price, p.reading.per)),
    ),
    nextRenewal:
      next === undefined
        ? null
        : { label: next.item.row.label, at: next.reading.renewsAt! },
    credits: formatTotals(credits),
    creditCount: credits.length,
    spend: formatTotals(
      readings.flatMap(({ reading }) =>
        reading.kind === "spend" ? [reading.amount] : [],
      ),
    ),
    attention: items
      .filter((i) => i.status !== "ok")
      .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]),
  };
}

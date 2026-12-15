import { z } from "zod";
import type {
  Money,
  ReaderResult,
} from "@plugins/integrations/plugins/billing/core";

// GitHub's enhanced billing platform, read through `gh api`:
//   GET /user — the login and the plan (`plan` is null without the `user` scope);
//   GET /users/{login}/settings/billing/usage?year&month — this month's usage
//   items (https://docs.github.com/en/rest/billing/usage, read 2026-12-11).
// Both need the `user` scope on gh's token: without it GitHub answers 404
// (X-Accepted-OAuth-Scopes: user — measured 2026-12-11).

export const GhUserSchema = z.object({
  login: z.string().min(1),
  plan: z.object({ name: z.string() }).nullable().optional(),
});
export type GhUser = z.infer<typeof GhUserSchema>;

/** One usage item, as the REST docs' schema lists it (only the fields read are required). */
const UsageItemSchema = z.object({
  date: z.string(),
  product: z.string(),
  sku: z.string(),
  quantity: z.number(),
  unitType: z.string(),
  grossAmount: z.number(),
  netAmount: z.number(),
});
export type UsageItem = z.infer<typeof UsageItemSchema>;

export const UsageReportSchema = z.object({
  usageItems: z.array(UsageItemSchema).optional(),
});

/** What the read tells the user when gh's token cannot read billing. */
export const NEEDS_USER_SCOPE_DETAIL =
  "gh's token lacks the `user` scope billing reads need: run `gh auth refresh -h github.com -s user`";

/**
 * What a personal plan includes each month for Actions
 * (https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions,
 * read 2026-12-11): compute as a dollar amount — no longer minutes; each
 * runner's per-minute price draws it down, so a macOS minute costs ~10× a
 * Linux one — and artifact storage, shared with Packages.
 */
export const PLAN_ALLOWANCES = {
  free: { label: "Free", computeCents: 1200, storageMb: 500 },
  pro: { label: "Pro", computeCents: 1800, storageMb: 1024 },
} as const;
export type PlanAllowance =
  (typeof PLAN_ALLOWANCES)[keyof typeof PLAN_ALLOWANCES];

/** The plan's allowance, or why there is none to measure against. */
export function planAllowance(
  user: GhUser,
):
  | { ok: true; allowance: PlanAllowance }
  | Extract<ReaderResult, { ok: false }> {
  if (user.plan === null || user.plan === undefined)
    return {
      ok: false,
      reason: "no-credential",
      detail: `GitHub did not say ${user.login}'s plan: ${NEEDS_USER_SCOPE_DETAIL}`,
    };
  const name = user.plan.name.toLowerCase();
  if (name === "free" || name === "pro")
    return { ok: true, allowance: PLAN_ALLOWANCES[name] };
  return {
    ok: false,
    reason: "unparseable",
    detail: `${user.login} is on GitHub's "${user.plan.name}" plan, whose included Actions usage equin does not know (it knows Free and Pro): see GitHub's billing page.`,
  };
}

/** How a usage item is measured, by its `unitType` (matched loosely: the docs list no values). */
type UnitClass = "minutes" | "gb-hours" | "other";

function unitClass(unitType: string): UnitClass {
  const u = unitType.toLowerCase().replace(/[^a-z]/g, "");
  if (u === "minute" || u === "minutes") return "minutes";
  if (/^(gigabyte|gb)hours?$/.test(u)) return "gb-hours";
  return "other";
}

const isProduct = (item: UsageItem, ...products: string[]): boolean =>
  products.includes(item.product.toLowerCase());

/** The Actions cache has its own 10 GB per-repository allowance, outside the shared storage. */
const isCache = (item: UsageItem): boolean => /cache/i.test(item.sku);

/** A month's window: its start, its end, and `now` within it. */
export interface MonthWindow {
  start: Date;
  end: Date;
  now: Date;
}

/**
 * Actions compute this month at list price (each item's `grossAmount`,
 * before the plan's included amount is taken off), in cents, against the
 * plan's included compute.
 */
export function actionsComputeReading(
  items: readonly UsageItem[],
  allowance: PlanAllowance,
  window: MonthWindow,
  forecast: (used: number) => number | null,
): ReaderResult {
  const minutes = items.filter(
    (i) => isProduct(i, "actions") && unitClass(i.unitType) === "minutes",
  );
  const used = Math.round(minutes.reduce((s, i) => s + i.grossAmount, 0) * 100);
  if (used < 0)
    return {
      ok: false,
      reason: "unparseable",
      detail: `GitHub's Actions compute adds up to a negative amount (${used / 100} USD)`,
    };
  return {
    ok: true,
    reading: {
      kind: "quota",
      used,
      limit: allowance.computeCents,
      unit: "¢",
      resetsAt: window.end.toISOString(),
      forecastAtReset: forecast(used),
    },
  };
}

/**
 * Actions artifacts and Packages storage, averaged over the month so far
 * (GitHub accrues it hourly, in GB-hours), in MB against the plan's shared
 * storage. The Actions cache is left out: it has its own allowance. An
 * Actions or Packages item in a unit the read does not know is
 * `unparseable`, naming it — never silently dropped.
 */
export function storageReading(
  items: readonly UsageItem[],
  allowance: PlanAllowance,
  window: MonthWindow,
): ReaderResult {
  const unknown = items.filter(
    (i) =>
      isProduct(i, "actions", "packages") &&
      unitClass(i.unitType) === "other" &&
      !/transfer|bandwidth/i.test(i.sku),
  );
  if (unknown.length > 0)
    return {
      ok: false,
      reason: "unparseable",
      detail: `GitHub's usage report has Actions / Packages items in units the read does not know: ${[...new Set(unknown.map((i) => `${i.sku} (${i.unitType})`))].join(", ")}`,
    };
  const gbHours = items
    .filter(
      (i) =>
        isProduct(i, "actions", "packages") &&
        unitClass(i.unitType) === "gb-hours" &&
        !isCache(i),
    )
    .reduce((s, i) => s + i.quantity, 0);
  const hours = Math.max(
    1,
    (Math.min(window.now.getTime(), window.end.getTime()) -
      window.start.getTime()) /
      3_600_000,
  );
  return {
    ok: true,
    reading: {
      kind: "quota",
      used: Math.max(0, Math.round((gbHours / hours) * 1024)),
      limit: allowance.storageMb,
      unit: "MB",
      resetsAt: window.end.toISOString(),
      // An average holds its level; it does not accrue toward the reset.
      forecastAtReset: null,
    },
  };
}

/** What GitHub bills this month: every item's `netAmount` (after the included usage), in USD. */
export function spendReading(items: readonly UsageItem[]): ReaderResult {
  const net = items.reduce((s, i) => s + i.netAmount, 0);
  if (net < 0)
    return {
      ok: false,
      reason: "unparseable",
      detail: `GitHub's usage report nets to a negative amount (${net} USD)`,
    };
  const amount: Money = {
    micros: Math.round(net * 1_000_000),
    currency: "USD",
  };
  return { ok: true, reading: { kind: "spend", amount, budget: null } };
}

import { z } from "zod";
import { MoneySchema } from "./money";
import { periodKey, PeriodSchema, type Period } from "./period";

// ── Declarations ─────────────────────────────────────────────────────────────
//
// A meter is declared once, as plain data, by the plugin of the service that
// draws from it. Four kinds (`plan`, `balance`, `quota`, `spend`), each read
// one of three ways (`source`): `counted` — equin counts its own calls through
// the service's metered client; `live` — a reader asks the provider (a later
// phase); `manual` — the user types it (a later phase).

/** The kinds of meter. */
export const METER_KINDS = ["plan", "balance", "quota", "spend"] as const;
export type MeterKind = (typeof METER_KINDS)[number];

/** How a meter's value is known. */
export const METER_SOURCES = ["counted", "live", "manual"] as const;
export type MeterSource = (typeof METER_SOURCES)[number];

/**
 * What a counted quota does once it is spent. Required, no default: every
 * quota answers it.
 * - `block`: the call that would pass the limit is refused (typed, never
 *   sent) until the period starts over.
 * - `allow-overage`: it goes through, and the first unit past the limit files
 *   a critical report — a paid overage the user chose to allow.
 */
export const ON_LIMIT = ["block", "allow-overage"] as const;
export type OnLimit = (typeof ON_LIMIT)[number];

/** What a meter is called on the page ("Emails this month"). */
const LabelSchema = z.string().trim().min(1);

/** A counted quota: `limit` `unit`s per `period`, counted by the metered client. */
export const CountedQuotaDeclSchema = z.object({
  kind: z.literal("quota"),
  source: z.literal("counted"),
  label: LabelSchema,
  unit: z.string().min(1),
  limit: z.number().int().positive(),
  period: PeriodSchema,
  onLimit: z.enum(ON_LIMIT),
});
export type CountedQuotaDecl = z.infer<typeof CountedQuotaDeclSchema>;

/**
 * A meter the user types in: a plan, a credit, a spend or a quota no API
 * tells equin about. Its reading is the newest entry typed for it
 * (`billing_manual_entries`); `why` says why it cannot be read ("the Cloud
 * Billing API exposes no credit balance"), shown beside it.
 */
export const ManualMeterDeclSchema = z.object({
  kind: z.enum(METER_KINDS),
  source: z.literal("manual"),
  label: LabelSchema,
  why: z.string().trim().min(1),
});
export type ManualMeterDecl = z.infer<typeof ManualMeterDeclSchema>;

/** A meter's declaration, by how it is read. Live meters come with their readers. */
export const MeterDeclSchema = z.discriminatedUnion("source", [
  CountedQuotaDeclSchema,
  ManualMeterDeclSchema,
]);
export type MeterDecl = z.infer<typeof MeterDeclSchema>;

/**
 * A quota equin counts itself: `limit` `unit`s per `period`. `onLimit` is
 * required — what a call past the limit does.
 */
export function quota(spec: {
  label: string;
  unit: string;
  limit: number;
  period: Period;
  onLimit: OnLimit;
}): CountedQuotaDecl {
  if (!Number.isSafeInteger(spec.limit) || spec.limit <= 0)
    throw new Error(
      `quota: limit must be a positive whole number of ${spec.unit}, got ${spec.limit}`,
    );
  // A zone Intl does not know throws here, where it is declared — not at the
  // first paid call.
  periodKey(spec.period, new Date(0));
  return {
    kind: "quota",
    source: "counted",
    label: LabelSchema.parse(spec.label),
    unit: spec.unit,
    limit: spec.limit,
    period: spec.period,
    onLimit: spec.onLimit,
  };
}

/**
 * A meter of `kind` the user types in, with why no code can read it. Its
 * value is whatever was typed last on the page (Debug → Subscriptions &
 * quotas).
 */
export function manual(spec: {
  kind: MeterKind;
  label: string;
  why: string;
}): ManualMeterDecl {
  return ManualMeterDeclSchema.parse({ ...spec, source: "manual" });
}

// ── Readings ─────────────────────────────────────────────────────────────────

const Instant = z.string().datetime();

/** A quota's state: `used` of `limit` `unit`s until `resetsAt` (`null`: never resets). */
export const QuotaReadingSchema = z.object({
  kind: z.literal("quota"),
  used: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  unit: z.string().trim().min(1),
  resetsAt: Instant.nullable(),
  /** Where `used` is headed by `resetsAt` at the current pace, when known. */
  forecastAtReset: z.number().nonnegative().nullable(),
});
export type QuotaReading = z.infer<typeof QuotaReadingSchema>;

/** How often a plan bills. */
export const PLAN_CYCLES = ["month", "year"] as const;
export type PlanCycle = (typeof PLAN_CYCLES)[number];

/** A subscription: its price per cycle, when it renews, and a limit it carries. */
export const PlanReadingSchema = z.object({
  kind: z.literal("plan"),
  price: MoneySchema,
  per: z.enum(PLAN_CYCLES),
  renewsAt: Instant.nullable(),
  /** A usage limit the plan carries (Claude Max's weekly limit). */
  extra: QuotaReadingSchema.nullable(),
});
export type PlanReading = z.infer<typeof PlanReadingSchema>;

/** A prepaid credit: `left` of `total`, until it expires. */
export const BalanceReadingSchema = z
  .object({
    kind: z.literal("balance"),
    left: MoneySchema,
    total: MoneySchema,
    expiresAt: Instant.nullable(),
  })
  .refine((b) => b.left.currency === b.total.currency, {
    message: "a balance's left and total are in one currency",
  })
  .refine((b) => b.left.micros <= b.total.micros, {
    message: "a balance cannot have more left than its total",
  });
export type BalanceReading = z.infer<typeof BalanceReadingSchema>;

/** Pay-as-you-go spend this period, against an optional budget. */
export const SpendReadingSchema = z
  .object({
    kind: z.literal("spend"),
    amount: MoneySchema,
    budget: MoneySchema.nullable(),
  })
  .refine((s) => s.budget === null || s.budget.currency === s.amount.currency, {
    message: "a spend and its budget are in one currency",
  });
export type SpendReading = z.infer<typeof SpendReadingSchema>;

/** One meter's reading, of its kind. */
export const ReadingSchema = z.discriminatedUnion("kind", [
  PlanReadingSchema,
  BalanceReadingSchema,
  QuotaReadingSchema,
  SpendReadingSchema,
]);
export type Reading = z.infer<typeof ReadingSchema>;

/** Why a read gave no reading. */
export const READ_FAILURES = [
  "no-credential",
  "refused",
  "unparseable",
] as const;
export type ReadFailure = (typeof READ_FAILURES)[number];

/**
 * What one read of a meter answered. A failure is the meter's state
 * ("failed 2 h ago: 401"), never a zero reading.
 */
export const ReadResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), reading: ReadingSchema }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(READ_FAILURES),
    detail: z.string(),
  }),
]);
export type ReadResult = z.infer<typeof ReadResultSchema>;

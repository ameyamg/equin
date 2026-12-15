import { z } from "zod";
import type {
  Money,
  ReaderResult,
} from "@plugins/integrations/plugins/billing/core";

// The Admin API's cost report, `GET /v1/organizations/cost_report`
// (https://platform.claude.com/docs/en/api/admin-api/usage-cost/get-cost-report,
// read 2026-12-11): the organization's Claude API costs in USD, in daily
// buckets (`bucket_width=1d`, the only width; at most 31 buckets a page),
// paged by `has_more` / `next_page`.

/** One result's `amount`: "Cost amount in lowest currency units (e.g. cents) as a decimal string" — `"123.45"` USD is $1.23. */
const AMOUNT = /^\d+(\.\d+)?$/;

const CostReportPageSchema = z.object({
  data: z.array(
    z.object({
      starting_at: z.string(),
      ending_at: z.string(),
      results: z.array(
        z.object({
          amount: z.string().regex(AMOUNT),
          currency: z.string(),
        }),
      ),
    }),
  ),
  has_more: z.boolean(),
  next_page: z.string().nullable(),
});
export type CostReportPage = z.infer<typeof CostReportPageSchema>;

/** At most this many buckets a page (the endpoint's maximum `limit`). */
export const COST_REPORT_PAGE_BUCKETS = 31;

/** The report's query for `[start, end)`, from `page` when paging on. */
export function costReportQuery(
  start: Date,
  end: Date,
  page: string | null,
): URLSearchParams {
  const q = new URLSearchParams({
    starting_at: start.toISOString(),
    ending_at: end.toISOString(),
    bucket_width: "1d",
    limit: String(COST_REPORT_PAGE_BUCKETS),
  });
  if (page !== null) q.set("page", page);
  return q;
}

/**
 * The end of the window a month-to-date read asks for: the end of today's
 * UTC bucket (so today's costs so far are in it), never past the month's end.
 */
export function costWindowEnd(now: Date, monthEnd: Date): Date {
  const tomorrow = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  return tomorrow < monthEnd ? tomorrow : monthEnd;
}

const ErrorSchema = z.object({
  error: z.object({ type: z.string(), message: z.string() }),
});

function errorText(body: unknown): string {
  const parsed = ErrorSchema.safeParse(body);
  return parsed.success
    ? `${parsed.data.error.type}: ${parsed.data.error.message}`
    : "no reason given";
}

/**
 * One page's answer: its buckets, or why the read has no reading. 401 / 403
 * are `refused` (the key is unknown, revoked, or not an Admin key); a body
 * of another shape is `unparseable`. A 429 or 5xx is Anthropic unable to
 * answer now — it throws, and the read job fails (the next due read asks
 * again).
 */
export function readCostReportPage(
  status: number,
  raw: string,
): { ok: true; page: CostReportPage } | Extract<ReaderResult, { ok: false }> {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    if (status === 429 || status >= 500)
      throw new Error(
        `Anthropic answered HTTP ${status}: ${raw.slice(0, 300)}`,
      );
    return {
      ok: false,
      reason: "unparseable",
      detail: `The cost report answered HTTP ${status}, not JSON: ${raw.slice(0, 300)}`,
    };
  }
  if (status === 401 || status === 403)
    return {
      ok: false,
      reason: "refused",
      detail: `Anthropic refused the Admin key (HTTP ${status}, ${errorText(body)}): make a new one in the Console → Settings → Admin keys and paste it in Settings → Accounts → Anthropic Admin.`,
    };
  if (status === 429 || status >= 500)
    throw new Error(
      `Anthropic answered the cost report with HTTP ${status}: ${errorText(body)}`,
    );
  if (status < 200 || status >= 300)
    return {
      ok: false,
      reason: "unparseable",
      detail: `The cost report answered HTTP ${status}: ${errorText(body)}`,
    };
  const parsed = CostReportPageSchema.safeParse(body);
  if (!parsed.success)
    return {
      ok: false,
      reason: "unparseable",
      detail: `The cost report answered an unknown shape: ${raw.slice(0, 300)}`,
    };
  return { ok: true, page: parsed.data };
}

/**
 * The cost every page reports, summed, as the spend reading. Amounts are
 * cents as decimal strings: a cent is 10 000 micros. A currency other than
 * USD (the docs: "currently always USD") is `unparseable`, never converted.
 */
export function costOfPages(pages: readonly CostReportPage[]): ReaderResult {
  let cents = 0;
  for (const page of pages)
    for (const bucket of page.data)
      for (const r of bucket.results) {
        if (r.currency !== "USD")
          return {
            ok: false,
            reason: "unparseable",
            detail: `The cost report has a cost in ${r.currency}; the meter reads USD only.`,
          };
        cents += Number(r.amount);
      }
  const amount: Money = { micros: Math.round(cents * 10_000), currency: "USD" };
  return { ok: true, reading: { kind: "spend", amount, budget: null } };
}

import { z } from "zod";
import type { ServerReport } from "@plugins/framework/plugins/server-core/core";
import { ReportKind, type ReportRow } from "@plugins/reports/server";
import { periodKey, day } from "../../core";
import type { ServiceEntry } from "./service";

/**
 * A provider refused a call for rate or quota (a 429, a 403 naming a rate or
 * quota limit) — whatever the service declares. The safety net under the
 * declared limits: the next limit nobody declared shows up here the first
 * day it is hit.
 */
export const BILLING_REFUSED_REPORT_KIND = "billing-refused";

/**
 * The words a provider's 403 body uses when it refuses for rate or quota,
 * not for permission: Google's `rateLimitExceeded` / `userRateLimitExceeded`
 * / `quotaExceeded` / `dailyLimitExceeded` / `RESOURCE_EXHAUSTED` ("User rate
 * limit exceeded"), GitHub's "API rate limit exceeded" / "secondary rate
 * limit". A 429 is a refusal whatever its body says.
 */
const RATE_OR_QUOTA =
  /\brate[ _-]?limit|\bquota[ _-]?exceeded|exceeded.{0,40}quota|RateLimitExceeded|dailyLimitExceeded|RESOURCE_EXHAUSTED|too many requests/i;

/** How much of a refusal's body the report keeps: enough to name the limit. */
const DETAIL_MAX = 300;

/**
 * Whether `response` is its provider refusing for rate or quota, and its
 * body's first words when it is. A 403's body is read from a clone, so the
 * caller still reads the response whole.
 */
export async function refusalOf(
  response: Response,
): Promise<{ status: number; detail: string } | null> {
  if (response.status !== 429 && response.status !== 403) return null;
  const text = await response.clone().text();
  if (response.status === 403 && !RATE_OR_QUOTA.test(text)) return null;
  return {
    status: response.status,
    detail: text.replace(/\s+/g, " ").trim().slice(0, DETAIL_MAX),
  };
}

const RefusedSchema = z.object({
  service: z.string(),
  /** The UTC day it was refused on: one report per service and day. */
  day: z.string(),
  status: z.number().int(),
  /** The refused request's host and path (no query: it may carry a key). */
  endpoint: z.string(),
  detail: z.string(),
  /** What the service declares it calls under: its limit meters' labels, or why it has none. */
  declared: z.string(),
  consoleUrl: z.string(),
});
type RefusedData = z.infer<typeof RefusedSchema>;

const UTC_DAY = day("UTC");

/** The report one refused call files. */
export function refusedReport(
  service: ServiceEntry,
  request: Request,
  refusal: { status: number; detail: string },
  now: Date,
): ServerReport {
  const url = new URL(request.url);
  const data: RefusedData = {
    service: service.id,
    day: periodKey(UTC_DAY, now),
    status: refusal.status,
    endpoint: `${request.method} ${url.host}${url.pathname}`,
    detail: refusal.detail.slice(0, DETAIL_MAX),
    declared:
      "none" in service.limits
        ? `no limits: ${service.limits.none}`
        : "uncounted" in service.limits
          ? `limits not counted: ${service.limits.uncounted}`
          : service.limits.meters
              .map((m) => service.meters[m]!.label)
              .join("; "),
    consoleUrl: service.consoleUrl,
  };
  return {
    kind: BILLING_REFUSED_REPORT_KIND,
    message: headline(data),
    data,
  };
}

const headline = (d: RefusedData): string =>
  `${d.service} was refused for rate or quota (${d.status}) on ${d.day}`;

function renderTask(row: ReportRow): { title: string; description: string } {
  const d = RefusedSchema.parse(row.data);
  return {
    title: `[billing] ${headline(d)}`,
    description: [
      `The provider of the external service \`${d.service}\` refused a call for rate or quota: \`${d.endpoint}\` answered ${d.status}.`,
      "",
      "```",
      d.detail,
      "```",
      "",
      `- What the service declares it calls under: ${d.declared}`,
      `- Provider console: ${d.consoleUrl}`,
      "",
      "Find which limit it hit. One the service does not declare goes into its `limits` (a `rate(…)` or `quota(…)` meter its client counts), so the next time it shows as pressure before it is a refusal. One it declares and still hit: find what spent it (a burst, a loop, a retry storm, another process on the same account) before raising anything.",
      "",
      `**Refusals that day:** ${row.count}`,
      `**First seen:** ${row.firstSeenAt.toISOString()}`,
      `**Last seen:** ${row.lastSeenAt.toISOString()}`,
    ].join("\n"),
  };
}

/** `billing-refused`: a provider refused a call for rate or quota. */
export const billingRefusedKind = ReportKind({
  kind: BILLING_REFUSED_REPORT_KIND,
  schema: RefusedSchema,
  fingerprint: (d: RefusedData) => `${d.service}@${d.day}`,
  meta: {
    tag: "[billing]",
    notif: "A provider refused a call for rate or quota",
    variant: "warning",
    category: "error",
  },
  renderTask,
});

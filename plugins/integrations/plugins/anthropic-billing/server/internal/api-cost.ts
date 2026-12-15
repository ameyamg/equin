import {
  ANTHROPIC_ADMIN_PROVIDER_ID,
  ANTHROPIC_API_VERSION,
} from "@plugins/auth/plugins/anthropic-admin/core";
import { getTokenFromCentral } from "@plugins/auth/server";
import {
  live,
  month,
  periodKey,
  periodResetsAt,
  periodStartsAt,
  type ReaderResult,
} from "@plugins/integrations/plugins/billing/core";
import {
  defineBillingReader,
  defineExternalService,
  type ReadContext,
} from "@plugins/integrations/plugins/billing/server";
import {
  costOfPages,
  costReportQuery,
  costWindowEnd,
  readCostReportPage,
  type CostReportPage,
} from "./cost-report";

const COST_MONTH = month("UTC");

/** No report has more pages than a month has days: past this, the paging is broken. */
const MAX_PAGES = 31;

/**
 * The Claude API billed to the Anthropic Console organization (pay-as-you-go,
 * drawn from its prepaid credits): what it cost this UTC month, read from the
 * Admin API's cost report. equin's own agents run on the Claude plan
 * (`claude-code`), so this is everything else the organization's API keys
 * spent.
 */
export const anthropicApi = defineExternalService({
  id: "anthropic-api",
  provider: "anthropic",
  account: "console",
  hosts: ["api.anthropic.com"],
  consoleUrl: "https://console.anthropic.com/settings/billing",
  cost: {
    meters: {
      "cost-month": live({
        kind: "spend",
        label: "Anthropic API this month",
        period: month("UTC"),
        everyMinutes: 360,
        cadence:
          "the cost report is in daily buckets and lags the usage it prices, so four reads a day follow it as closely as it moves",
      }),
    },
  },
  limits: {
    uncounted:
      "The Admin API rate-limits its callers without publishing a figure for the cost report; equin reads it four times a day.",
  },
});

/** What to do when equin holds no Admin key. */
export const NO_ADMIN_KEY_DETAIL =
  "Connect an Anthropic Admin key in Settings → Accounts → Anthropic Admin (create one in the Console → Settings → Admin keys).";

/**
 * The Admin key, or why the read has none. Central offline (a throw from
 * `getTokenFromCentral`) or another token failure is a fault, thrown.
 */
async function adminKey(): Promise<
  { ok: true; key: string } | Extract<ReaderResult, { ok: false }>
> {
  const res = await getTokenFromCentral({
    providerId: ANTHROPIC_ADMIN_PROVIDER_ID,
  });
  if (res.ok) return { ok: true, key: res.accessToken };
  if (res.needsConsent === true)
    return { ok: false, reason: "no-credential", detail: NO_ADMIN_KEY_DETAIL };
  if (res.code === "checkout-refused")
    return {
      ok: false,
      reason: "no-credential",
      detail: `Only main reads the cost report: ${res.message}`,
    };
  throw new Error(`Anthropic Admin key unavailable: ${res.message}`);
}

/** This UTC month's API cost: every page of the cost report from the month's start. */
async function readApiCost({
  now,
  signal,
}: ReadContext): Promise<ReaderResult> {
  const key = await adminKey();
  if (!key.ok) return key;
  const period = periodKey(COST_MONTH, now);
  const start = periodStartsAt(COST_MONTH, period);
  const monthEnd = periodResetsAt(COST_MONTH, period);
  if (start === null || monthEnd === null)
    throw new Error("unreachable: a month has a start and an end");
  const end = costWindowEnd(now, monthEnd);
  const pages: CostReportPage[] = [];
  let next: string | null = null;
  do {
    if (pages.length === MAX_PAGES)
      return {
        ok: false,
        reason: "unparseable",
        detail: `The cost report kept paging past ${MAX_PAGES} pages for one month.`,
      };
    const url = `https://api.anthropic.com/v1/organizations/cost_report?${costReportQuery(start, end, next).toString()}`;
    const res = await anthropicApi.fetch(
      new Request(url, {
        headers: {
          "x-api-key": key.key,
          "anthropic-version": ANTHROPIC_API_VERSION,
        },
        signal,
      }),
    );
    const page = readCostReportPage(res.status, await res.text());
    if (!page.ok) return page;
    pages.push(page.page);
    next = page.page.has_more ? page.page.next_page : null;
    if (page.page.has_more && next === null)
      return {
        ok: false,
        reason: "unparseable",
        detail: "The cost report said it has more pages but gave no next_page.",
      };
  } while (next !== null);
  return costOfPages(pages);
}

export const anthropicApiCostReader = defineBillingReader(
  anthropicApi,
  "cost-month",
  readApiCost,
);

import {
  live,
  month,
  paceAtReset,
  periodKey,
  periodResetsAt,
  periodStartsAt,
  type ReaderResult,
} from "@plugins/integrations/plugins/billing/core";
import {
  declareExternalService,
  defineBillingReader,
  type ReadContext,
} from "@plugins/integrations/plugins/billing/server";
import { ghRead } from "./gh";
import {
  actionsComputeReading,
  GhUserSchema,
  planAllowance,
  spendReading,
  storageReading,
  UsageReportSchema,
  type MonthWindow,
  type PlanAllowance,
  type UsageItem,
} from "./usage";

/** GitHub bills a personal account per calendar month, in UTC. */
const BILLING_MONTH = month("UTC");

const EVERY_MINUTES = 360;
const CADENCE =
  "GitHub updates usage a few times a day (artifact storage within 6 to 12 hours), so four reads a day follow it";

/**
 * The GitHub account `gh` is signed in as: its plan's included Actions
 * compute and storage, and what GitHub bills past them. equin reaches GitHub
 * through the `gh` program, so the service has no HTTP client.
 */
export const githubService = declareExternalService({
  id: "github",
  provider: "github",
  account: "personal",
  transport: "subprocess",
  consoleUrl: "https://github.com/settings/billing",
  cost: {
    meters: {
      spend: live({
        kind: "spend",
        label: "GitHub billed this month",
        period: month("UTC"),
        everyMinutes: EVERY_MINUTES,
        cadence: CADENCE,
      }),
    },
  },
  limits: {
    meters: {
      "actions-compute": live({
        kind: "quota",
        label:
          "GitHub Actions compute this month (¢ at list price, of the plan's included amount)",
        everyMinutes: EVERY_MINUTES,
        cadence: CADENCE,
      }),
      storage: live({
        kind: "quota",
        label:
          "GitHub Actions & Packages storage (MB, averaged over the month so far)",
        everyMinutes: EVERY_MINUTES,
        cadence: CADENCE,
      }),
    },
  },
});

/** This month's usage items, the plan's allowance and the month's window — or why there are none. */
async function readUsage(
  { now, signal }: ReadContext,
  needsPlan: boolean,
): Promise<
  | {
      ok: true;
      items: UsageItem[];
      allowance: PlanAllowance | null;
      window: MonthWindow;
    }
  | Extract<ReaderResult, { ok: false }>
> {
  const user = await ghRead("user", GhUserSchema, signal);
  if (!user.ok) return user;
  let allowance: PlanAllowance | null = null;
  if (needsPlan) {
    const plan = planAllowance(user.value);
    if (!plan.ok) return plan;
    allowance = plan.allowance;
  }
  const key = periodKey(BILLING_MONTH, now);
  const start = periodStartsAt(BILLING_MONTH, key);
  const end = periodResetsAt(BILLING_MONTH, key);
  if (start === null || end === null)
    throw new Error("unreachable: a month has a start and an end");
  const [year, mon] = key.split("-");
  const report = await ghRead(
    `users/${user.value.login}/settings/billing/usage?year=${year}&month=${Number(mon)}`,
    UsageReportSchema,
    signal,
  );
  if (!report.ok) return report;
  return {
    ok: true,
    items: report.value.usageItems ?? [],
    allowance,
    window: { start, end, now },
  };
}

export const githubComputeReader = defineBillingReader(
  githubService,
  "actions-compute",
  async (ctx) => {
    const u = await readUsage(ctx, true);
    if (!u.ok) return u;
    if (u.allowance === null) throw new Error("unreachable: plan asked for");
    const { start, end, now } = u.window;
    return actionsComputeReading(u.items, u.allowance, u.window, (used) =>
      paceAtReset(used, start, now, end),
    );
  },
);

export const githubStorageReader = defineBillingReader(
  githubService,
  "storage",
  async (ctx) => {
    const u = await readUsage(ctx, true);
    if (!u.ok) return u;
    if (u.allowance === null) throw new Error("unreachable: plan asked for");
    return storageReading(u.items, u.allowance, u.window);
  },
);

export const githubSpendReader = defineBillingReader(
  githubService,
  "spend",
  async (ctx) => {
    const u = await readUsage(ctx, false);
    if (!u.ok) return u;
    return spendReading(u.items);
  },
);

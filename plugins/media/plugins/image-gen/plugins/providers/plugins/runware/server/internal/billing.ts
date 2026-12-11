import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  RUNWARE_API_URL,
  RUNWARE_DASHBOARD_URL,
} from "@plugins/auth/plugins/runware/core";
import {
  adaptedSpend,
  live,
  money,
  month,
  periodKey,
  periodResetsAt,
  periodStartsAt,
  type AdaptedState,
} from "@plugins/integrations/plugins/billing/core";
import {
  defineBillingAdapter,
  defineBillingReader,
  defineExternalService,
} from "@plugins/integrations/plugins/billing/server";
import { _imageGenRequests } from "@plugins/media/plugins/image-gen/plugins/images/server";
import type { RunwareKey } from "./generate";
import { centralRunwareKey } from "./key";
import {
  balanceTask,
  readBalanceAnswer,
  RUNWARE_NO_KEY_DETAIL,
} from "./balance";

/** The image provider id the requests table records (`runwareImageProvider.id`). */
const RUNWARE_IMAGE_PROVIDER = "runware";

const SPEND_MONTH = month("UTC");

/**
 * Runware as an external service: every call (a generation, a collect, an
 * image download from its `*.runware.ai` hosts, the balance read) goes
 * through this client. Its meters are read, never counted per call: the
 * balance asked of Runware, the month's spend from image-gen's own request
 * ledger — so its `fetch` takes no charge.
 */
export const runwareService = defineExternalService({
  id: "runware",
  provider: "runware",
  account: "workspace",
  // api.runware.ai, and the image hosts a collected task's URLs point at (im.runware.ai).
  hosts: ["api.runware.ai", "*.runware.ai"],
  consoleUrl: RUNWARE_DASHBOARD_URL,
  cost: {
    meters: {
      balance: live({
        kind: "balance",
        label: "Runware balance",
        // Topped up at will, so Runware tells only what is left: the floor
        // is its edge: below it, it is time to top up.
        lowBelow: money(5, "USD"),
        everyMinutes: 360,
        cadence:
          "the balance only moves when images are generated, and each generation's own cost is in the spend meter at once; four reads a day catch a top-up or a drift",
      }),
      "spend-month": adaptedSpend({
        label: "Runware images this month",
        period: SPEND_MONTH,
        ledger:
          "image-gen's request ledger (image_gen_requests): each Runware request's billed cost, or its estimate while the cost is unknown",
        billed: true,
      }),
    },
  },
  limits: {
    none: "Runware publishes no rate limit or quota: the prepaid balance (a cost meter) is the only cap, and its floor warns before it runs out.",
  },
});

/** One HTTP call through the Runware client, in the shape the generate and collect deps take. */
export function runwareFetch(
  url: string,
  init: RequestInit,
): Promise<Response> {
  return runwareService.fetch(new Request(url, init));
}

/**
 * The balance reader: `getDetails` through the client. No key stored is
 * `no-credential`; central unable to give one now throws (a deployment
 * fault, the job fails and the next due read asks again).
 */
export function readRunwareBalance(
  key: RunwareKey,
  fetchFn: (url: string, init: RequestInit) => Promise<Response>,
) {
  return async ({ signal }: { signal: AbortSignal }) => {
    const k = await key();
    if (k.kind === "none")
      return {
        ok: false as const,
        reason: "no-credential" as const,
        detail: RUNWARE_NO_KEY_DETAIL,
      };
    if (k.kind === "unavailable")
      throw new Error(`Runware key unavailable: ${k.message}`);
    const res = await fetchFn(RUNWARE_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${k.key}`,
      },
      body: JSON.stringify(balanceTask(crypto.randomUUID())),
      signal,
    });
    return readBalanceAnswer(res.status, await res.text());
  };
}

export const runwareBalanceReader = defineBillingReader(
  runwareService,
  "balance",
  readRunwareBalance(centralRunwareKey, runwareFetch),
);

/** This UTC month's Runware requests: each one's billed cost, or its estimate while unknown. */
async function readRunwareSpend(): Promise<{ "spend-month": AdaptedState }> {
  const now = new Date();
  const key = periodKey(SPEND_MONTH, now);
  const start = periodStartsAt(SPEND_MONTH, key);
  const end = periodResetsAt(SPEND_MONTH, key);
  if (start === null || end === null)
    throw new Error("unreachable: a month has a start and an end");
  const r = _imageGenRequests;
  const [row] = await db
    .select({
      usd: sql`coalesce(sum(coalesce(${r.costUsd}, ${r.estimatedUsd})), 0)`.mapWith(
        Number,
      ),
      at: sql`max(${r.createdAt})`.mapWith((v: string | Date | null) =>
        v === null ? null : new Date(v).toISOString(),
      ),
    })
    .from(r)
    .where(
      and(
        eq(r.provider, RUNWARE_IMAGE_PROVIDER),
        gte(r.createdAt, start),
        lt(r.createdAt, end),
      ),
    );
  if (row === undefined) throw new Error("an aggregate answers one row");
  return {
    "spend-month": {
      kind: "spend",
      periodKey: key,
      amount: money(row.usd, "USD"),
      at: row.at,
    },
  };
}

/** Re-read on every write to the request ledger. */
export const runwareBillingAdapter = defineBillingAdapter(runwareService, {
  reads: {
    tables: [_imageGenRequests],
    reason: "this month's Runware requests and their costs",
  },
  read: readRunwareSpend,
});

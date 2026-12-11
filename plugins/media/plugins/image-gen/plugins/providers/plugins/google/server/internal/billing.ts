import { and, eq, gte, lt, max, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  adaptedSpend,
  month,
  periodKey,
  type AdaptedState,
} from "@plugins/integrations/plugins/billing/core";
import {
  defineBillingAdapter,
  defineExternalService,
} from "@plugins/integrations/plugins/billing/server";
import { spendMonthRange } from "@plugins/media/plugins/image-gen/plugins/images/core";
import { _imageGenRequests } from "@plugins/media/plugins/image-gen/plugins/images/server";

/** The provider id this plugin's requests are recorded under (`image_gen_requests.provider`). */
const PROVIDER_ID = "google";

/** Image generation's spend month: UTC, the images plugin's own budget month. */
const SPEND_MONTH = month("UTC");

/**
 * The Gemini API (generativelanguage.googleapis.com) with the user's Gemini
 * API key: this plugin's image generations (the Interactions endpoint) and
 * auth/gemini's key check (the free model list, from central). Paid per
 * call, billed to the key's Cloud project, where a Google AI Pro / Ultra
 * plan's monthly credit pays first.
 *
 * Its spend is counted where it is born: every request is recorded in
 * image_gen_requests with its estimate before the call and Google's own
 * figure after (images' budget reservation), so the meter is an adapter over
 * that ledger, and the client takes no charge.
 */
export const geminiService = defineExternalService({
  id: "gemini",
  provider: "google",
  account: "cloud-billing",
  hosts: ["generativelanguage.googleapis.com"],
  consoleUrl: "https://aistudio.google.com/billing",
  cost: {
    meters: {
      "image-spend": adaptedSpend({
        label: "Gemini image generation",
        period: SPEND_MONTH,
        ledger:
          "image_gen_requests of the google provider: each request's recorded cost, or its estimate while the cost is unknown (counts err high)",
        billed: true,
      }),
    },
  },
  limits: {
    uncounted:
      "Gemini's per-project rate limits (requests a minute and a day, by model and billing tier, 429 RESOURCE_EXHAUSTED past them) are not counted: equin generates an image at a time, on a person's ask.",
  },
});

/** This UTC month's Gemini image spend, and the newest request it covers. */
async function readGeminiSpend(): Promise<{ "image-spend": AdaptedState }> {
  const key = periodKey(SPEND_MONTH, new Date());
  const { start, end } = spendMonthRange(key);
  const r = _imageGenRequests;
  const [row] = await db
    .select({
      usd: sql`coalesce(sum(coalesce(${r.costUsd}, ${r.estimatedUsd})), 0)`.mapWith(
        Number,
      ),
      at: max(r.createdAt),
    })
    .from(r)
    .where(
      and(
        eq(r.provider, PROVIDER_ID),
        gte(r.createdAt, start),
        lt(r.createdAt, end),
      ),
    );
  if (row === undefined) throw new Error("an aggregate answers one row");
  return {
    "image-spend": {
      kind: "spend",
      periodKey: key,
      amount: { micros: Math.round(row.usd * 1_000_000), currency: "USD" },
      at: row.at === null ? null : row.at.toISOString(),
    },
  };
}

/** Re-read on every write to the image requests ledger. */
export const geminiBillingAdapter = defineBillingAdapter(geminiService, {
  reads: {
    tables: [_imageGenRequests],
    reason: "this month's Gemini image requests and their cost",
  },
  read: readGeminiSpend,
});

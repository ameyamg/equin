import { z } from "zod";
import {
  money,
  type ReaderResult,
} from "@plugins/integrations/plugins/billing/core";

/**
 * The balance read: Runware's `accountManagement` / `getDetails` task, an
 * account read that generates nothing
 * (https://runware.ai/docs/models-api/account-management, read 2026-12-11).
 */
export function balanceTask(taskUUID: string): unknown[] {
  return [{ taskType: "accountManagement", taskUUID, operation: "getDetails" }];
}

/**
 * What the read needs of `getDetails`' answer: `balance`, "Current account
 * balance" — a float in US dollars (the docs name no unit; Runware's
 * dashboard, its pricing and each task's `cost` are all USD).
 */
const DetailsSchema = z.object({
  data: z
    .array(
      z.object({
        taskType: z.literal("accountManagement"),
        balance: z.number(),
      }),
    )
    .min(1),
});

const ErrorsSchema = z.object({
  errors: z.array(z.object({ code: z.string(), message: z.string() })).min(1),
});

function errorText(body: unknown): string {
  const parsed = ErrorsSchema.safeParse(body);
  return parsed.success
    ? parsed.data.errors.map((e) => `${e.code}: ${e.message}`).join("; ")
    : "no reason given";
}

/** What to do when equin holds no Runware key. */
export const RUNWARE_NO_KEY_DETAIL =
  "Connect a Runware API key in Settings → Accounts → Runware (create one in Runware's dashboard → API Keys).";

/**
 * Reads `getDetails`' answer as the balance meter's reading. 401 (a key
 * Runware does not know) and 403 (a key without account-read permission) are
 * `refused`; a body of another shape is `unparseable`. A 429 or 5xx is
 * Runware unable to answer now, not a reading: it throws, and the read job
 * fails (the next due read asks again).
 */
export function readBalanceAnswer(status: number, raw: string): ReaderResult {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    if (status === 429 || status >= 500)
      throw new Error(`Runware answered HTTP ${status}: ${raw.slice(0, 300)}`);
    return {
      ok: false,
      reason: "unparseable",
      detail: `Runware answered HTTP ${status}, not JSON: ${raw.slice(0, 300)}`,
    };
  }
  if (status === 401)
    return {
      ok: false,
      reason: "refused",
      detail: `Runware refused the key (${errorText(body)}): paste a current one in Settings → Accounts → Runware.`,
    };
  if (status === 403)
    return {
      ok: false,
      reason: "refused",
      detail: `The Runware key may not read its account (${errorText(body)}): give it account access in Runware's dashboard → API Keys, or paste a key that has it.`,
    };
  if (status === 429 || status >= 500)
    throw new Error(`Runware answered HTTP ${status}: ${errorText(body)}`);
  if (status < 200 || status >= 300)
    return {
      ok: false,
      reason: "unparseable",
      detail: `Runware answered the balance read with HTTP ${status}: ${errorText(body)}`,
    };
  const parsed = DetailsSchema.safeParse(body);
  if (!parsed.success)
    return {
      ok: false,
      reason: "unparseable",
      detail: `Runware's getDetails answered an unknown shape: ${raw.slice(0, 300)}`,
    };
  const balance = parsed.data.data[0]?.balance;
  if (balance === undefined) throw new Error("unreachable: .min(1)");
  if (balance < 0)
    return {
      ok: false,
      reason: "unparseable",
      detail: `Runware reports a negative balance ($${balance}), which a balance reading cannot hold: see Runware's dashboard.`,
    };
  return {
    ok: true,
    reading: {
      kind: "balance",
      left: money(balance, "USD"),
      // Topped up at will: Runware tells only what is left.
      total: null,
      expiresAt: null,
    },
  };
}

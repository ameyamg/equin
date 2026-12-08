import { z } from "zod";
import type { AuthIdentity } from "@plugins/auth/core";

/**
 * The key check: Runware's `accountManagement` / `getDetails` task, an account
 * read that generates nothing
 * (https://runware.ai/docs/models-api/account-management). A key Runware
 * does not know is HTTP 401 (`invalidApiKey`).
 */
export function keyCheckTask(taskUUID: string): unknown[] {
  return [{ taskType: "accountManagement", taskUUID, operation: "getDetails" }];
}

const ErrorsSchema = z.object({
  errors: z.array(z.object({ code: z.string(), message: z.string() })).min(1),
});

/** Only what the check reads: the workspace's name, for the account row. */
const DetailsSchema = z.object({
  data: z
    .array(
      z.object({
        taskType: z.literal("accountManagement"),
        organizationName: z.string().optional(),
      }),
    )
    .min(1),
});

function errorText(body: unknown): string {
  const parsed = ErrorsSchema.safeParse(body);
  return parsed.success
    ? parsed.data.errors.map((e) => `${e.code}: ${e.message}`).join("; ")
    : "no reason given";
}

/**
 * Reads the key check's answer: the identity to store, or a throw in words
 * the setup shows. `raw` is the body as text, so a non-JSON answer is quoted.
 *
 * A 403 is accepted: Runware answers 401 for a key it does not know, and 403
 * for a known key without permission for this request — such a key
 * authenticated, and whether it may generate is the generation's own answer.
 */
export function readKeyCheck(status: number, raw: string): AuthIdentity {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    throw new Error(
      `Runware's key check answered HTTP ${status}, not JSON: ${raw.slice(0, 300)}`,
    );
  }
  if (status === 401) {
    throw new Error(
      `Runware refused this key (${errorText(body)}). Copy it again from Runware's dashboard → API Keys.`,
    );
  }
  if (status === 403) {
    return { accountId: "primary", displayName: "Runware API key" };
  }
  if (status < 200 || status >= 300) {
    throw new Error(
      `Runware's key check failed (HTTP ${status}): ${errorText(body)}`,
    );
  }
  const parsed = DetailsSchema.safeParse(body);
  if (!parsed.success) {
    throw new Error(
      `Runware's key check answered an unknown shape (HTTP ${status}): ${raw.slice(0, 300)}`,
    );
  }
  const name = parsed.data.data[0]?.organizationName;
  return {
    accountId: "primary",
    displayName: name ? `Runware · ${name}` : "Runware API key",
  };
}

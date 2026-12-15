import { z } from "zod";
import {
  ghApiCall,
  GhUnreachableError,
} from "@plugins/integrations/plugins/github-cli/core";
import { noteUnreachable } from "@plugins/infra/plugins/health/plugins/internet/server";
import { SpawnFailedError } from "@plugins/infra/plugins/spawn/core";
import type { ReaderResult } from "@plugins/integrations/plugins/billing/core";
import { NEEDS_USER_SCOPE_DETAIL } from "./usage";

export const NO_GH_DETAIL =
  "Install the GitHub CLI and sign in: brew install gh && gh auth login";

type Failure = Extract<ReaderResult, { ok: false }>;

/**
 * What a failed `gh api` said, as a read failure: not signed in →
 * `no-credential` (sign in); a 403 or 404 → `no-credential` (the billing
 * reads answer 404 to a token without the `user` scope). Anything else is
 * `null`: not a state of the meter, a fault the caller throws.
 */
export function ghFailure(stderr: string): Failure | null {
  if (/gh auth login|not logged in/i.test(stderr))
    return { ok: false, reason: "no-credential", detail: NO_GH_DETAIL };
  // A rate limit is transient, not a missing scope: the read throws and the
  // next due read asks again.
  if (/rate limit/i.test(stderr)) return null;
  if (/\(HTTP 40[34]\)/.test(stderr))
    return {
      ok: false,
      reason: "no-credential",
      detail: NEEDS_USER_SCOPE_DETAIL,
    };
  return null;
}

/** `gh api <path>`, its JSON parsed by `schema`: the value, or why the read has none. */
export async function ghRead<T>(
  path: string,
  schema: z.ZodType<T>,
  signal: AbortSignal,
): Promise<{ ok: true; value: T } | Failure> {
  const gh = Bun.which("gh");
  if (gh === null)
    return { ok: false, reason: "no-credential", detail: NO_GH_DETAIL };
  let stdout: string;
  try {
    stdout = await ghApiCall(gh, [path], { signal });
  } catch (err) {
    // GitHub never reached: told to the internet monitor (gh is no service
    // client, so nothing else does), then thrown — the read job records it
    // as the meter's `unreachable` state.
    if (err instanceof GhUnreachableError) {
      noteUnreachable(err);
      throw err;
    }
    if (err instanceof SpawnFailedError) {
      const failure = ghFailure(err.stderr);
      if (failure !== null) return failure;
    }
    throw err;
  }
  let body: unknown;
  try {
    body = JSON.parse(stdout);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return {
      ok: false,
      reason: "unparseable",
      detail: `gh api ${path} answered something that is not JSON: ${stdout.trim().slice(0, 200)}`,
    };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    return {
      ok: false,
      reason: "unparseable",
      detail: `gh api ${path} answered an unknown shape (${z.prettifyError(parsed.error)}): ${stdout.trim().slice(0, 200)}`,
    };
  return { ok: true, value: parsed.data };
}

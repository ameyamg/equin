import type {
  ResendEmail,
  ResendSendResult,
} from "@plugins/integrations/plugins/resend/server";
import type { DeploySecretValue } from "@plugins/apps/plugins/deploy/plugins/deploy-secrets/server";

// The one send / record / retry path every email job of the intake shares
// (notify, confirm, the mail check).

/** The notification's sender, on the domain verified in Resend. */
export const NOTIFY_FROM = "equin <noreply@equin.ai>";

/** What one email job needs to send: the key, the client, its attempt budget. */
export interface SendDeps {
  /** The approved Resend key, as the box sees it. */
  apiKey: DeploySecretValue;
  send: (apiKey: string, email: ResendEmail) => Promise<ResendSendResult>;
  /** 1-based, and the job's budget: the last attempt records `failed`. */
  attempt: number;
  maxAttempts: number;
  now: Date;
}

/** Thrown for a failed send, so the job retries (and, finally, dead-letters). */
export class NotifySendError extends Error {
  override name = "NotifySendError";
}

/**
 * Send one email with an approved key. A failure — Resend refusing it, or no
 * answer at all — is recorded through `recordError` (with `final` on the
 * job's last attempt, so the row can say `failed`) and THROWN, so the job
 * retries. Answers the provider's id.
 */
export async function sendOrRecord(
  apiKey: string,
  email: ResendEmail,
  deps: SendDeps,
  recordError: (error: string, final: boolean) => Promise<unknown>,
): Promise<string> {
  const final = deps.attempt >= deps.maxAttempts;
  let result: ResendSendResult;
  try {
    result = await deps.send(apiKey, email);
  } catch (err) {
    // No answer at all (network, timeout): the same retry path as a refusal.
    await recordError(err instanceof Error ? err.message : String(err), final);
    throw err;
  }
  if (!result.ok) {
    // A spent quota is refused before anything is sent; the retry is the
    // job's, as for a refusal by Resend (the quota may have started over).
    const error =
      "refused" in result
        ? `Not sent: Resend's ${result.meter} quota is spent until ${result.resetsAt ?? "it is raised"}`
        : `Resend answered ${result.status}: ${result.error}`;
    await recordError(error, final);
    throw new NotifySendError(error);
  }
  return result.id;
}

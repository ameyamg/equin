import type {
  Query,
  SDKAssistantMessageError,
  SDKResultMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { withDeadline } from "@plugins/packages/plugins/deadline/core";
import { createSleepMeter } from "@plugins/packages/plugins/sleep-clock/core";
import { claudeQuery, type ClaudeQueryInput } from "./session";

/** What a turn ends with: a success, or an error result carrying its reason. */
export type ClaudeTurnResult = SDKResultMessage;

/**
 * Claude Code's own kind of API failure (`rate_limit` — a plan usage limit —,
 * `authentication_failed`, `server_error`, …), as the turn's synthetic
 * assistant message names it.
 */
export type ClaudeApiError = SDKAssistantMessageError;

/**
 * A finished turn: its result, and the kind of API failure the turn's last
 * assistant message named (`null` when none did). The result's text says the
 * same in words ("You've hit your weekly limit · resets 5am"); `apiError` is
 * the structured fact a caller branches on.
 */
export interface ClaudeTurn {
  result: ClaudeTurnResult;
  apiError: ClaudeApiError | null;
  /** Set when the turn ended in an error result the machine caused (see {@link TurnInterruption}). */
  interruption: TurnInterruption | null;
}

/**
 * Why a turn that failed was cut by the machine it ran on, not by Claude Code
 * or the model — read from facts, never from Claude Code's words:
 *
 * - `machine-slept` — the machine slept at least {@link INTERRUPTING_SLEEP_MS}
 *   while the turn ran (the sleep clock): the request in flight is dead on
 *   the wake (2026-12-15: two title calls started a second before the lid
 *   closed, 13 min asleep);
 * - `api-unreachable` — the last retry notice Claude Code gave was for a
 *   request that got no HTTP answer at all (`api_retry` with no status and no
 *   `no_response` — that one is the API slow to answer, not the network
 *   gone: no network, DNS failing). It retries with backoff past any deadline
 *   (2026-12-15: Wi-Fi rejoined 2 min after the wake).
 *
 * An error result counts only when its API error is one a lost connection
 * produces ({@link CONNECTION_API_ERRORS}): a refused sign-in, a billing
 * error or max turns is Claude Code's answer, whatever the machine did.
 *
 * The turn may succeed if made again once the machine is back.
 */
export type TurnInterruption = "machine-slept" | "api-unreachable";

/** A turn that ended without its result: timed out, or the CLI died before answering. */
export class ClaudeTurnError extends Error {
  constructor(
    message: string,
    readonly timedOut: boolean,
    /** Set when the machine cut it ({@link TurnInterruption}). */
    readonly interruption: TurnInterruption | null = null,
  ) {
    super(message);
    this.name = "ClaudeTurnError";
  }
}

/**
 * The shortest sleep that counts: a laptop on battery naps for a few seconds
 * all the time, and the turn's deadline already runs on awake time — a nap
 * that short is no evidence the request died. The incidents slept minutes.
 */
export const INTERRUPTING_SLEEP_MS = 10_000;

/** The API errors of an error result a lost connection can produce (Claude Code's "went to sleep mid-response" is `server_error`). */
export const CONNECTION_API_ERRORS: ReadonlySet<ClaudeApiError | null> =
  new Set<ClaudeApiError | null>(["server_error", "unknown", null]);

/** What a turn saw that tells a machine-made failure apart: see {@link TurnInterruption}. */
interface TurnWitness {
  /** Claude Code's last retry notice was for a request that got no HTTP answer, and nothing streamed since. */
  retryingUnanswered: boolean;
}

/** The interruption a failed turn's facts prove, if any — sleep first: it causes the other. */
export function interruptionOf(
  sleptMs: number | null,
  witness: TurnWitness,
): TurnInterruption | null {
  if (sleptMs !== null && sleptMs >= INTERRUPTING_SLEEP_MS)
    return "machine-slept";
  if (witness.retryingUnanswered) return "api-unreachable";
  return null;
}

/**
 * The result message a session ends with. The SDK throws once the CLI reports
 * an error result ("Claude Code returned an error result: …") — after it has
 * yielded that result, which carries the reason in full, so a thrown error
 * after a result is the result; one before any result is the failure.
 */
async function readResult(
  session: Query,
  witness: TurnWitness,
): Promise<Omit<ClaudeTurn, "interruption">> {
  let result: SDKResultMessage | undefined;
  let apiError: ClaudeApiError | null = null;
  try {
    for await (const message of session) {
      if (message.type === "system" && message.subtype === "api_retry")
        witness.retryingUnanswered =
          message.error_status === null && message.no_response === undefined;
      // Anything streamed after a retry notice means the retry got through;
      // the result itself is how it ended, not a sign it did.
      else if (message.type !== "result") witness.retryingUnanswered = false;
      if (message.type === "result") result = message;
      else if (message.type === "assistant") apiError = message.error ?? null;
    }
  } catch (err) {
    if (result === undefined) throw err;
  }
  if (result === undefined)
    throw new ClaudeTurnError("Claude Code ended without a result", false);
  return { result, apiError };
}

/**
 * One prompt, one result: a session on `input`'s account that runs `prompt`
 * to its result message and closes. `timeoutMs` is a real ceiling: past it the
 * session is aborted (the CLI killed) and the await rejects with a timed-out
 * {@link ClaudeTurnError} whether or not the SDK's stream ever settles.
 *
 * Returns the result whatever it says — success or an error result (a usage
 * limit, max turns) is the caller's to read, with the API failure the turn
 * named, if any; it throws only when there is no result to read. Either way a
 * failure the machine caused (it slept, or the API could not be reached) says
 * so ({@link TurnInterruption}).
 */
export async function runClaudeTurn(
  input: Omit<ClaudeQueryInput, "bin" | "prompt" | "options"> & {
    prompt: string;
    options: Omit<ClaudeQueryInput["options"], "abortController">;
    timeoutMs: number;
  },
): Promise<ClaudeTurn> {
  const abortController = new AbortController();
  const sleep = createSleepMeter();
  const witness: TurnWitness = { retryingUnanswered: false };
  const interruption = () => {
    const read = sleep.read();
    return interruptionOf(read.supported ? read.sleptMs : null, witness);
  };
  const session = claudeQuery({
    env: input.env,
    prompt: input.prompt,
    options: { ...input.options, abortController },
  });
  let turn: Omit<ClaudeTurn, "interruption">;
  try {
    turn = await withDeadline(
      readResult(session, witness),
      input.timeoutMs,
      () => {
        abortController.abort();
        const cut = interruption();
        return new ClaudeTurnError(
          `Claude Code did not finish within ${input.timeoutMs}ms and was killed${cut ? ` (${cut})` : ""}.`,
          true,
          cut,
        );
      },
    );
  } catch (err) {
    if (err instanceof ClaudeTurnError) {
      if (err.timedOut || err.interruption) throw err;
      throw new ClaudeTurnError(err.message, false, interruption());
    }
    // The SDK's own failure before any result ("Claude Code process exited
    // with code N"): kept as it came unless the machine explains it.
    const cut = interruption();
    if (!cut) throw err;
    throw new ClaudeTurnError(
      `${err instanceof Error ? err.message : String(err)} (${cut})`,
      false,
      cut,
    );
  } finally {
    session.close();
  }
  const failed = turn.result.subtype !== "success" || turn.result.is_error;
  return {
    ...turn,
    interruption:
      failed && CONNECTION_API_ERRORS.has(turn.apiError)
        ? interruption()
        : null,
  };
}

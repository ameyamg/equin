import { z } from "zod";
import {
  reportServerError,
  serverRetiredSignal,
} from "@plugins/framework/plugins/server-core/core";
import { crashFieldsOf } from "@plugins/packages/plugins/error-subject/core";
import { activeClaudeAccountId } from "@plugins/infra/plugins/claude-cli/plugins/accounts/server";
import { noteClaudeCodeFailure } from "@plugins/infra/plugins/claude-cli/plugins/availability/server";
import {
  ClaudeTurnError,
  claudeSessionEnv,
  runClaudeTurn,
  type ClaudeQueryInput,
  type ClaudeTurn,
  type ClaudeTurnResult,
  type TurnInterruption,
} from "@plugins/infra/plugins/claude-cli/plugins/sdk/server";
import {
  cliFlagFor,
  requireModel,
  type ModelTier,
} from "@plugins/conversations/plugins/model-provider/core";
import { getModelCatalog } from "@plugins/conversations/plugins/model-provider/plugins/catalog/server";
import { callModelTokens, type CallModelTokens } from "./call-tokens";
import { recordClaudeCliCall } from "./record-call";

// A one-shot generation is one Agent SDK turn (infra/claude-cli/sdk) on the
// ACTIVE Claude account — the one new agents launch on — under the host facts
// alone (`claudeSessionEnv`'s default base), never this process's environment.
// It used to spawn `claude --print` by hand with no account at all, so it
// always ran on the computer's own login: a switched account never reached a
// task title, and a full system account failed every background generation.

export interface RunClaudePrintInput {
  tier: ModelTier;
  prompt: string;
  system?: string;
  timeoutMs?: number;
  // Identifies the caller for the debug call log. Required so every entry in
  // the pane has a meaningful "what launched this" label.
  source: {
    name: string;
    context?: Record<string, unknown>;
    /**
     * The domain record this call is being made FOR, so a feature plugin can
     * later ask "which model calls produced this record?" (the `claudeCliCallsFor` value, `claude-cli.calls-for`).
     *
     * MUST be a globally unique row id — a UUID / DB row id. The column is NOT
     * namespaced by `source.name`, so a per-caller ordinal ("run-3") would collide
     * across callers and serve one plugin another's prompts. Put human-readable
     * ids in `context` instead; that is the label, this is the key.
     */
    correlationId?: string;
  };
}

export class ClaudeCliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaudeCliError";
  }
}

/**
 * The account the call ran on is at a plan usage limit (Claude Code named the
 * turn's failure `rate_limit`). Not a fault: the account's limits say when it
 * resets (runtime-sdk's usage reading), and a background job waits for that
 * instead of failing (`heldAtClaudeLimit`, runtime-sdk/machine). So it is not
 * filed as a crash report — a caller that cannot wait decides what it means.
 */
export class ClaudeUsageLimitError extends ClaudeCliError {
  constructor(
    message: string,
    /** The Claude account whose limit was reached. */
    readonly accountId: string,
  ) {
    super(message);
    this.name = "ClaudeUsageLimitError";
  }
}

/**
 * Why a call was cut by something around it rather than by Claude Code or the
 * model: the machine slept or could not reach the API (the turn's own facts,
 * `TurnInterruption`), or this backend is being stopped — the gateway's stop
 * signals the backend's whole process group, so the Claude Code it started
 * dies with it ("exited with code 143", "terminated by signal SIGTERM"; main's
 * restarts on 2026-12-10 and 12-11).
 */
export type ClaudeInterruption = TurnInterruption | "backend-stopping";

/**
 * The call was cut by the machine or by this backend's stop
 * ({@link ClaudeInterruption}), not by a fault: the same call may answer once
 * the machine is back, or on the next backend. Recorded in the call log, not
 * filed as a crash. A background job waits and calls again
 * (`heldAtClaudeLimit`, runtime-sdk/machine); any other caller sees a
 * {@link ClaudeCliError} like any failed call.
 */
export class ClaudeInterruptedError extends ClaudeCliError {
  constructor(
    message: string,
    readonly interruption: ClaudeInterruption,
  ) {
    super(message);
    this.name = "ClaudeInterruptedError";
  }
}

/**
 * The model answered something its `output` schema rejects (or no structured
 * answer at all). A {@link ClaudeCliError}: a caller that treats every model
 * failure alike still catches it; one that counts unusable answers (a sort
 * marked failed after two) tells it apart.
 */
export class ClaudeOutputError extends ClaudeCliError {
  constructor(message: string) {
    super(message);
    this.name = "ClaudeOutputError";
  }
}

/**
 * A generation with no tools. With `output` (a zod schema) it answers a
 * value of that schema: the session is handed the schema as its output
 * format (Claude Code makes the model answer through it and validates it),
 * and the answer is parsed with the same schema — one declaration, so the two
 * cannot disagree. An answer the schema still rejects throws
 * {@link ClaudeOutputError}. Without `output`, the result's text.
 */
export function runClaudePrint<T>(
  input: RunClaudePrintInput & { output: z.ZodType<T, unknown> },
): Promise<T>;
export function runClaudePrint(
  input: RunClaudePrintInput & { output?: undefined },
): Promise<string>;
export async function runClaudePrint<T>(
  input: RunClaudePrintInput & { output?: z.ZodType<T, unknown> },
): Promise<T | string> {
  const timeoutMs = input.timeoutMs ?? 15_000;
  // A family always resolves (to its current version in the live catalog).
  const resolvedModel = requireModel(input.tier, getModelCatalog());
  // `tools: []` disables every tool so the model can't go off and plan/edit;
  // `systemPrompt` replaces (not appends) the default system prompt so the
  // project's CLAUDE.md context doesn't leak in and bias output away from the
  // requested format; `persistSession: false` avoids polluting the user's
  // resume list with throwaway one-shot calls. `cwd: "/tmp"` so claude doesn't
  // auto-discover project CLAUDE.md files (defensive — the system prompt
  // replacement should already cover this).
  const options: ClaudeQueryInput["options"] = {
    cwd: "/tmp",
    tools: [],
    ...(input.system ? { systemPrompt: input.system } : {}),
  };
  const output = input.output;
  if (output === undefined)
    return invokeClaude({
      options,
      input,
      timeoutMs,
      resolvedModel,
      answerOf: (r) => r.result,
    });
  return invokeClaude({
    options: { ...options, outputFormat: outputFormatOf(output) },
    input,
    timeoutMs,
    resolvedModel,
    answerOf: (r) => parseStructuredOutput(r.structured_output, output),
  });
}

/** A zod schema as the session's output format. */
export function outputFormatOf(
  output: z.ZodType<unknown, unknown>,
): NonNullable<ClaudeQueryInput["options"]>["outputFormat"] {
  return {
    type: "json_schema",
    // Draft-07, not zod's default 2020-12: the CLI validates the schema with
    // a validator that only knows draft-07, and refuses any other `$schema`
    // ("no schema with key or ref …/draft/2020-12/schema").
    schema: z.toJSONSchema(output, { target: "draft-7" }),
  };
}

/** The structured answer of a successful result, checked against `output`. */
export function parseStructuredOutput<T>(
  structured: unknown,
  output: z.ZodType<T, unknown>,
): T {
  if (structured === undefined)
    throw new ClaudeOutputError(
      "Claude Code ended its turn without a structured answer",
    );
  const answer = output.safeParse(structured);
  if (!answer.success) {
    throw new ClaudeOutputError(
      `Claude Code answered outside its schema: ${answer.error.message}`,
    );
  }
  return answer.data;
}

/**
 * Run `input.prompt` as one turn with `options` on the active account and
 * return `answerOf` its successful result — recording the call in the log
 * either way. An error result (max turns), a timeout or a CLI that died throws
 * {@link ClaudeCliError} with Claude Code's own words, filed as a crash report;
 * an account at its usage limit throws {@link ClaudeUsageLimitError}, and a
 * call the machine or this backend's stop cut throws
 * {@link ClaudeInterruptedError} — neither filed (each is a known state with
 * a way back, not a fault).
 */
export async function invokeClaude<T>({
  options,
  input,
  timeoutMs,
  resolvedModel,
  answerOf,
}: {
  options: ClaudeQueryInput["options"];
  input: RunClaudePrintInput;
  timeoutMs: number;
  resolvedModel: ReturnType<typeof requireModel>;
  answerOf: (result: Extract<ClaudeTurnResult, { subtype: "success" }>) => T;
}): Promise<T> {
  const startedAt = performance.now();
  let output: string | undefined;
  let costUsd: number | null = null;
  let tokens: CallModelTokens[] = [];
  let caughtError: Error | undefined;
  // Resolved once: the account the turn runs on is the one its cost is filed
  // under, even if the active account switches mid-call.
  let accountId: string | null = null;
  try {
    accountId = await activeClaudeAccountId();
    let turn: ClaudeTurn;
    try {
      turn = await runClaudeTurn({
        env: await claudeSessionEnv(accountId),
        prompt: input.prompt,
        options: {
          // What `claude --print` loaded: the user's own settings and env
          // overrides, so a generation runs as their Claude Code does (a
          // caller may narrow it).
          settingSources: ["user"],
          ...options,
          model: cliFlagFor(resolvedModel),
          persistSession: false,
        },
        timeoutMs,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const cut =
        err instanceof ClaudeTurnError && err.interruption
          ? err.interruption
          : // The CLI died (not our deadline) while this backend is retired.
            // Checked after the failure: the stop's SIGTERM reaches this
            // process (which marks itself retired) as it reaches its child.
            // Not airtight both ways: a CLI dying of its own fault in a
            // swap's drain reads as the stop, and a child's exit seen before
            // our own SIGTERM handler ran still reads as a crash.
            !(err instanceof ClaudeTurnError && err.timedOut) &&
              serverRetiredSignal().aborted
            ? "backend-stopping"
            : null;
      if (cut) throw new ClaudeInterruptedError(message, cut);
      if (err instanceof ClaudeTurnError) {
        // A timeout is a different fact from a refusal ("the model took too
        // long" vs "the CLI refused") and only one is worth retrying with the
        // same prompt; a CLI that died may be Claude Code itself.
        if (!err.timedOut) noteClaudeCodeFailure();
        throw new ClaudeCliError(err.message);
      }
      // The SDK's own failures — "Claude Code process exited with code N" —
      // may be Claude Code itself (signed out since the last check), so the
      // status the app shows is re-checked against this evidence.
      noteClaudeCodeFailure();
      throw new ClaudeCliError(message);
    }
    const { result, apiError, interruption } = turn;
    // What the turn cost, at API prices — an error result's too: the tokens
    // it spent were drawn from the account all the same.
    costUsd = result.total_cost_usd;
    // The tokens it used, per model — what the usage ledger files and prices
    // (`total_cost_usd` stays the call log's display value only).
    tokens = callModelTokens(result.modelUsage);
    if (result.subtype !== "success" || result.is_error) {
      const detail =
        result.subtype === "success"
          ? result.result
          : result.errors.join("; ") || result.subtype;
      const message = `Claude Code answered an error (${apiError ?? result.subtype}): ${detail.trim() || "<no output>"}`;
      if (apiError === "rate_limit")
        throw new ClaudeUsageLimitError(message, accountId);
      if (interruption) throw new ClaudeInterruptedError(message, interruption);
      throw new ClaudeCliError(message);
    }
    output = result.result;
    return answerOf(result);
  } catch (err) {
    caughtError = err instanceof Error ? err : new Error(String(err));
    throw err;
  } finally {
    const durationMs = Math.round(performance.now() - startedAt);
    // A usage limit and an interruption are states with a way back (the
    // reset; the machine back, the next backend), not faults.
    if (
      caughtError &&
      !(caughtError instanceof ClaudeUsageLimitError) &&
      !(caughtError instanceof ClaudeInterruptedError)
    ) {
      reportServerError({
        message: `[claude-cli] ${input.source.name}: ${caughtError.message}`,
        ...crashFieldsOf(caughtError),
      });
    }
    // eslint-disable-next-line detached-work-safety/no-untracked-detached-work -- observability write: records a claude-cli call log; must stay profiler-invisible
    void recordClaudeCliCall({
      model: resolvedModel,
      sourceName: input.source.name,
      sourceContext: input.source.context ?? null,
      prompt: input.prompt,
      system: input.system ?? null,
      output: output ?? null,
      error: caughtError ? caughtError.message : null,
      durationMs,
      correlationId: input.source.correlationId ?? null,
      accountId,
      costUsd,
      tokens,
      at: new Date(),
    });
  }
}

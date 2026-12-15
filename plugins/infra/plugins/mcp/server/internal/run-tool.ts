import { z } from "zod";
import { serverRetiredSignal } from "@plugins/framework/plugins/server-core/core";
import { armAwakeDeadline } from "@plugins/packages/plugins/deadline/core";
import { createCancellation } from "@plugins/packages/plugins/cancellation/core";
import { formatRunStillRunning, RUN_TOOL_RESUME_PARAM } from "../../core";
import {
  tool,
  type McpConversationTool,
  type McpToolCallContext,
  type McpToolRegistration,
  type McpToolResult,
} from "./mcp";

/**
 * How long one call waits on its run before it answers "still running".
 *
 * Claude Code's own limit is not the bound: a tool call's answer opens at
 * once (an SSE stream with keep-alives), so its first-byte timeout never
 * fires. What bounds a call is the backend serving it — see {@link McpRunTool}.
 */
export const RUN_TOOL_CALL_WAIT_MS = 9 * 60_000;

const RESUME_PARAM = RUN_TOOL_RESUME_PARAM;

/**
 * What `start` / `resume` answer: the run to wait on, or an answer at once —
 * words (a refusal) or the whole answer's blocks (work that needed no run).
 */
export type McpRunStart =
  | { kind: "run"; runId: string }
  | { kind: "answer"; answer: string | McpToolResult["content"] };

/** What `wait` answers: the run's outcome, or where it stands now. */
export type McpRunWait =
  /**
   * The run's outcome: words (one text block), or the whole answer's blocks
   * (images with their summary, as `generate_image` answers).
   */
  | { kind: "done"; answer: string | McpToolResult["content"] }
  /** Still going when `until` aborted — `text` says how far it got. */
  | { kind: "running"; text: string };

/**
 * A tool whose work is a RUN that outlives the request: work the tool starts
 * (or joins) and that goes on in a process of its own — a supervised job — so
 * it survives the backend that started it. The tool call only WAITS on it.
 *
 * The framework owns the wait, which is what this declaration exists for:
 *
 * - a call waits at most {@link RUN_TOOL_CALL_WAIT_MS}, then answers that the
 *   run is still going and how to wait again (the tool's `runId` parameter,
 *   added here — the tool does not declare it);
 * - the moment the gateway swaps this backend out (server-core's
 *   `serverRetiredSignal`, the gateway's retire notice) it answers the same,
 *   at once. Waiting on would hold the old backend — on main, its slot — for
 *   the drain's whole 30 s, and the call would be cut anyway, its answer lost
 *   (report-1795631244-jxa565: run_project_command held two main switches
 *   30 s each, all three calls cut, 2026-12-10). The agent calls again and
 *   lands on the new backend; the run is joined, never started twice.
 *
 * So a tool declared this way cannot hold a request for minutes or past a
 * switch: its handler has no wait of its own to write. A tool whose work runs
 * INSIDE the request (it would die with the backend) is not a run tool — move
 * the work into a supervised job first.
 */
export interface McpRunTool<T extends z.ZodRawShape> extends Omit<
  McpConversationTool<T>,
  "handler" | "inputSchema"
> {
  /** The tool's own parameters; `runId` is added by the framework. */
  readonly inputSchema: T;
  /** Start (or join) the run the call asks for, or answer at once (a refusal). */
  start: (
    args: z.output<z.ZodObject<T>>,
    ctx: McpToolCallContext,
  ) => Promise<McpRunStart>;
  /**
   * A call with `runId`: check the run is this caller's to wait on (answer a
   * refusal otherwise) — the id came from the agent.
   */
  resume: (runId: string, ctx: McpToolCallContext) => Promise<McpRunStart>;
  /**
   * Wait for the run until it ends or `until` aborts (the call's bound, or the
   * backend retired), never longer — `until` may already be aborted when this
   * is called (a backend retired before the run started): then answer where
   * the run stands at once. Must not cancel the run. `ctx` is the call that
   * waits — after a switch, the resuming call, not the one that started it.
   */
  wait: (
    runId: string,
    until: AbortSignal,
    ctx: McpToolCallContext,
  ) => Promise<McpRunWait>;
}

function text(t: string): McpToolResult {
  return { content: [{ type: "text", text: t }] };
}

function answerOf(answer: string | McpToolResult["content"]): McpToolResult {
  return typeof answer === "string" ? text(answer) : { content: answer };
}

/**
 * Wait on `runId` until it ends, `waitMs` of awake time passes or `retired`
 * aborts — and answer in words an agent acts on. Exported for its test.
 */
export async function waitOnRun(
  toolName: string,
  runId: string,
  wait: (runId: string, until: AbortSignal) => Promise<McpRunWait>,
  opts: { waitMs: number; retired: AbortSignal },
): Promise<McpToolResult> {
  const until = createCancellation(`${toolName}: the wait on run ${runId}`);
  let why: "bound" | "retired" | null = null;
  const stop = (reason: "bound" | "retired"): void => {
    why ??= reason;
    until.cancel();
  };
  const disarm = armAwakeDeadline(opts.waitMs, () => stop("bound"));
  const onRetired = (): void => stop("retired");
  if (opts.retired.aborted) onRetired();
  else opts.retired.addEventListener("abort", onRetired, { once: true });
  try {
    const outcome = await wait(runId, until.signal);
    if (outcome.kind === "done") return answerOf(outcome.answer);
    return text(
      formatRunStillRunning({
        toolName,
        runId,
        why:
          why === "retired"
            ? { kind: "retired" }
            : {
                kind: "bound",
                waitedMinutes: Math.round(opts.waitMs / 60_000),
              },
        standing: outcome.text,
      }),
    );
  } finally {
    disarm();
    opts.retired.removeEventListener("abort", onRetired);
  }
}

/** Declare a run tool ({@link McpRunTool}); listed in `register` like `Mcp.tool`. */
export function runTool<T extends z.ZodRawShape>(
  decl: McpRunTool<T>,
): McpToolRegistration {
  if (RESUME_PARAM in decl.inputSchema)
    throw new Error(
      `MCP run tool "${decl.name}" declares "${RESUME_PARAM}" itself: the framework adds it`,
    );
  const { start, resume, wait, inputSchema, ...rest } = decl;
  const shape = {
    ...inputSchema,
    [RESUME_PARAM]: z
      .string()
      .optional()
      .describe(
        "A run this tool answered as still running: wait on it again instead of starting one (its other parameters are then ignored).",
      ),
  };
  return tool({
    ...rest,
    inputSchema: shape,
    async handler(args, ctx) {
      const { [RESUME_PARAM]: runId, ...own } = args as Record<
        string,
        unknown
      > & { [RESUME_PARAM]?: string };
      const started =
        runId === undefined
          ? await start(own as z.output<z.ZodObject<T>>, ctx)
          : await resume(runId, ctx);
      if (started.kind === "answer") return answerOf(started.answer);
      return waitOnRun(
        decl.name,
        started.runId,
        (id, until) => wait(id, until, ctx),
        {
          waitMs: RUN_TOOL_CALL_WAIT_MS,
          retired: serverRetiredSignal(),
        },
      );
    },
  });
}

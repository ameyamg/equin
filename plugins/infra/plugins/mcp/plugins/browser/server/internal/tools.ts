import { z } from "zod";
import { Mcp, type McpCallerContext } from "@plugins/infra/plugins/mcp/server";
import { MCP_UNATTACHED_ID } from "@plugins/infra/plugins/mcp/core";
import { RECORDED_BROWSER_TOOLS } from "@plugins/debug/plugins/browser-recordings/core";
import { browserToolSpecs } from "../../shared/tools";
import type {
  HostCall,
  HostCallStep,
  HostToolResult,
} from "../../shared/protocol";
import {
  awaitHostCallRun,
  HostPredatesCallRunsError,
  peekHostCallRun,
  startHostCallRun,
} from "./host-client";
import {
  callStepsInRequest,
  recordedAnswer,
  recordingCalls,
} from "./record-call";
import { resolveTarget } from "./target";

for (const name of RECORDED_BROWSER_TOOLS)
  if (!(name in browserToolSpecs))
    throw new Error(
      `browser-recordings records "${name}", which is not a browser tool`,
    );

/** What the backend that answers a call run needs to finish it, kept with the run by the host. */
const CallCallerSchema = z.object({
  tool: z.string(),
  args: z.unknown(),
  /** The run holds the recording's settle and screenshot after the call. */
  recorded: z.boolean(),
  startedAt: z.string(),
});
type CallCaller = z.infer<typeof CallCallerSchema>;

/** The session a caller browses in: its conversation's, or the one shared by unattached sessions. */
function sessionOf(ctx: McpCallerContext): string {
  return ctx.conversationId ?? MCP_UNATTACHED_ID;
}

/**
 * A call run the host does not know: never this session's, or dropped with
 * the host (its idle exit, or main replacing it after a push that changed its
 * code). The call may or may not have run.
 */
class BrowserCallGoneError extends Error {
  constructor(tool: string, runId: string) {
    super(
      `No browser call ${runId} of this conversation: the agent browser host drops its runs when it restarts (main replaces it when a push changes its code), so this ${tool} call may or may not have run. Look at the page (browser_tabs / browser_screenshot) before calling ${tool} again without runId.`,
    );
  }
}

/** The answer of a call run that ended: its recording written first when it holds one. */
async function answerOf(
  steps: readonly HostCallStep[],
  caller: CallCaller,
  toolUseId: string | null,
): Promise<HostToolResult> {
  // A run started recorded but answered by a call with no tool-use id has
  // nowhere to show its recording: its call's outcome alone.
  if (caller.recorded && toolUseId !== null)
    return recordedAnswer(
      steps,
      { ...caller, startedAt: new Date(caller.startedAt) },
      toolUseId,
    );
  const [outcome] = steps;
  if (outcome === undefined)
    throw new Error(`the ${caller.tool} run answered no step`);
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.result;
}

/**
 * The agent browser's MCP tools, as this backend registers them: each one of
 * `shared/tools.ts`, run in the machine's host process. The target is
 * resolved here — it is a database read, and the host has no database. A
 * page-changing call is recorded under the agent's tool call (when the client
 * named it), so the conversation shows its frame under the call.
 *
 * Each is a run tool (`Mcp.runTool`): the call is a HOST RUN (`/call-runs/*`)
 * the backend only waits on, so a main switch answers it at once with its run
 * id and the next backend joins it — a call runs as long as an agent's script
 * or a page makes it (p99 30–60 s; 2026-12-17: a `browser_javascript` sleeping
 * 20 s held main's old slot 16 s past a switch, report-1795631244-jxa565).
 * On a host that predates the runs, the call runs inside the request, as
 * before, until main replaces the host.
 *
 * Also served to a session equin did not launch (`unattached`): it browses
 * under one shared session, keyed `MCP_UNATTACHED_ID` (closed when idle like
 * any other), its routes land on main, and nothing is recorded — a recording
 * is shown under a conversation's tool call, and there is none.
 */
export const browserTools = Object.entries(browserToolSpecs).map(
  ([name, spec]) =>
    Mcp.runTool({
      name,
      unattached: true,
      description: spec.description,
      inputSchema: spec.inputSchema,
      async start(args, ctx) {
        const conversationId = sessionOf(ctx);
        const target = await resolveTarget(ctx.conversationId);
        const call: HostCall = { tool: name, args };
        const caller: CallCaller = {
          tool: name,
          args,
          recorded:
            ctx.conversationId !== null &&
            ctx.toolUseId !== null &&
            RECORDED_BROWSER_TOOLS.has(name),
          startedAt: new Date().toISOString(),
        };
        const calls = caller.recorded ? recordingCalls(call) : [call];
        try {
          const runId = await startHostCallRun({
            conversationId,
            target,
            calls,
            caller,
          });
          return { kind: "run", runId };
        } catch (err) {
          if (!(err instanceof HostPredatesCallRunsError)) throw err;
          const steps = await callStepsInRequest(
            { conversationId, target },
            calls,
          );
          const answer = await answerOf(steps, caller, ctx.toolUseId);
          return { kind: "answer", answer: answer.content };
        }
      },
      async resume(runId, ctx) {
        const run = await peekHostCallRun({
          runId,
          conversationId: sessionOf(ctx),
        });
        if (run.kind === "unknown") throw new BrowserCallGoneError(name, runId);
        return { kind: "run", runId };
      },
      async wait(runId, until, ctx) {
        const waited = await awaitHostCallRun(
          { runId, conversationId: sessionOf(ctx) },
          until,
        );
        // Stopped waiting (a switch, or the call's bound): answer at once,
        // asking the host nothing more — a retiring backend must not wait on it.
        if (waited === null)
          return {
            kind: "running",
            text: `The ${name} call goes on in the agent browser.`,
          };
        if (waited.kind === "unknown")
          throw new BrowserCallGoneError(name, runId);
        const answer = await answerOf(
          waited.steps,
          CallCallerSchema.parse(waited.caller),
          ctx.toolUseId,
        );
        return { kind: "done", answer: answer.content };
      },
    }),
);

import type {
  HostCall,
  HostCallStep,
  HostToolResult,
} from "../shared/protocol";

/**
 * A call run's work (`POST /call-runs/start`): each call in order, each to its
 * own outcome, timed on the host. A call's own failure (an `Error`: a selector
 * that matched nothing, a script that threw) is its step's outcome and the
 * next call still runs — a recording films what a failure left. Anything else
 * thrown is a bug and fails the whole run.
 */
export async function runCallSteps(
  calls: readonly HostCall[],
  run: (call: HostCall) => Promise<HostToolResult>,
  setPhase: (phase: string) => void,
): Promise<HostCallStep[]> {
  const steps: HostCallStep[] = [];
  for (const [i, call] of calls.entries()) {
    setPhase(
      calls.length === 1
        ? `running ${call.tool}`
        : `running ${call.tool} (${i + 1} of ${calls.length})`,
    );
    const t0 = performance.now();
    try {
      const result = await run(call);
      steps.push({ ok: true, result, durationMs: elapsed(t0) });
    } catch (err) {
      if (!(err instanceof Error)) throw err;
      steps.push({ ok: false, error: err.message, durationMs: elapsed(t0) });
    }
  }
  return steps;
}

function elapsed(t0: number): number {
  return Math.round(performance.now() - t0);
}

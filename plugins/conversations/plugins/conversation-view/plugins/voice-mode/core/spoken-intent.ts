import { isStopCommand } from "./barge-in";

/**
 * What the agent is doing when a spoken turn is over:
 * - `writing` — its reply is streaming (text or thinking);
 * - `tool` — a tool runs (a build, a search): its turn is busy but not talking;
 * - `idle` — no turn runs.
 */
export type AgentActivity = "writing" | "tool" | "idle";

/**
 * What a finished spoken turn does:
 * - `stop` — it was only "stop": the agent's running turn is stopped, as by
 *   the Stop button. Nothing is sent.
 * - `silence` — only "stop" with no turn running: nothing to stop but the voice.
 * - `send` — an ordinary turn. `now`: the agent is writing, so the turn
 *   interrupts it and runs at once (the CLI keeps a queued turn until its
 *   next tool boundary); while a tool runs it waits for it — a side remark
 *   never kills a build.
 */
export type SpokenIntent =
  { kind: "stop" } | { kind: "silence" } | { kind: "send"; now: boolean };

export function spokenIntent(text: string, agent: AgentActivity): SpokenIntent {
  if (isStopCommand(text))
    return agent === "idle" ? { kind: "silence" } : { kind: "stop" };
  return { kind: "send", now: agent === "writing" };
}

import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import type { LaunchOptionDef } from "../../core";
import type { PluginId } from "@plugins/framework/plugins/plugin-id/core";

/**
 * What an apply gets besides the value. Deliberately NOT the task's
 * dependencies: every consumer that gates on them re-queries live rows, so a
 * snapshot passed down here would only be a second, staler truth.
 */
export interface TaskLaunchContext {
  taskId: string;
  /**
   * The plugin the task is filed or launched from, threaded into whatever the
   * apply arms (auto-start's marker `armedFrom` → the conversation's
   * `launchedFrom`).
   */
  armedFrom: PluginId;
}

/**
 * The server half of ONE launch option — every way this option is written onto
 * a task. Both verbs live on a single entry so an option stays one registration
 * in one plugin folder, and so a verb added later has an obvious home.
 */
export interface TaskLaunchServerEntry<V> {
  /** The same core token the web control declares — the entry's id and schema. */
  def: LaunchOptionDef<V>;
  /**
   * Refuses a parsed value the schema cannot judge — one that depends on
   * runtime state (auto-start: a model version this machine retired). Runs in
   * `resolveLaunchOptions`, BEFORE any task exists, so a refusal leaves no
   * half-filed task; it throws an `HttpError` (typically 400) naming the
   * problem. Omitted when the schema is the whole check.
   */
  validate?: (value: V) => void;
  /**
   * Writes one already-parsed drafted value onto a freshly created task — and
   * nothing more: an apply never starts, wakes or enqueues anything (auto-start
   * only records its marker). The HOST starts the task, once every option is
   * written: the launch reads them all (preprompt, thinking mode, workspace…)
   * off the task's rows, so a launch woken by one apply could run before a
   * later apply wrote its row, and launch without it (conv-1796859517-gedz8l
   * ran without its preprompt). Hosts: `POST /api/tasks/chain` wakes the
   * auto-start launcher after its applies; `POST /api/tasks/launch` launches
   * inline after them.
   */
  apply: (ctx: TaskLaunchContext, value: V) => Promise<void>;
  /**
   * Copies this option from a spawning task onto a task it spawned (the
   * task-filing MCP tools). Positional `(from, to)` so a plugin's own
   * `inherit<Option>` mutation registers as a direct function reference.
   *
   * OMITTING THIS IS THE DECLARATION that the option is not inherited — the
   * absence is the opt-out, exactly as an absent `useTaskBinding` marks a web
   * control draft-only. See auto-start, whose apply *arms* a launch: inheriting
   * it would start an agent for every task an agent files.
   *
   * Takes no {@link TaskLaunchContext}: `armedFrom` exists to thread provenance
   * into what an apply arms, and an inheritable option arms nothing.
   */
  inherit?: (fromTaskId: string, toTaskId: string) => Promise<void>;
  /**
   * Copies this option from a task onto the task that takes its work over
   * (a supervisor's `handoff`: a new task, the same work in a fresh context).
   * Unlike `inherit`, the target is not a smaller piece of the work but the
   * same run continued, so an option that decides how the run goes (its
   * preprompt, its thinking mode, its workspace) carries whole.
   *
   * OMITTING THIS IS THE DECLARATION that the option does not carry: one that
   * arms a launch (auto-start — the hand-off arms its own) or that the
   * successor states by itself (the mandate).
   */
  carry?: (fromTaskId: string, toTaskId: string) => Promise<void>;
}

const ServerToken = defineServerContribution<TaskLaunchServerEntry<unknown>>(
  "taskLaunchServer",
  { docLabel: (c) => c.def.id },
);

/** Erases `V` for storage; see the web slot's `contributeOption` for the why. */
function contributeServer<V>(entry: TaskLaunchServerEntry<V>) {
  return ServerToken(entry as unknown as TaskLaunchServerEntry<unknown>);
}

/**
 * Server half of the launch-option registry: how an option is written onto a
 * task, both when drafted and when inherited. Consumers read only the aggregate
 * — a drafted value whose id has no registered entry is a 400, never a silently
 * dropped setting.
 */
export const TaskLaunchServer = Object.assign(contributeServer, ServerToken);

import {
  asPluginId,
  type PluginId,
} from "@plugins/framework/plugins/plugin-id/core";
import type { createTask } from "@plugins/tasks/plugins/tasks-core/server";
import type {
  TaskFilingStart,
  TasksFileGrant,
} from "@plugins/tasks/plugins/tasks-core/core";
import type { ConfigValues } from "@plugins/config_v2/core";
import {
  fillPrompt,
  type PromptText,
} from "@plugins/config_v2/plugins/prompts/core";
import { taskFilingPromptsConfig } from "../../core";
import type {
  ModelCatalog,
  ModelChoice,
} from "@plugins/conversations/plugins/model-provider/core";
import {
  DEFAULT_MODEL_CHOICE,
  assertChoiceLaunchable,
} from "@plugins/conversations/plugins/model-provider/core";
import {
  TASK_TRACKS,
  type TaskTrack,
} from "@plugins/tasks/plugins/task-track/core";
import { checkAfterIds } from "../../core";
import { subSupervisorMandate } from "@plugins/tasks/plugins/mandate-presets/core";
import type { RewireOptions } from "../../server/internal/rewire-dependencies";
import type { UserRequestCitation } from "@plugins/tasks/plugins/task-request/core";
import type { VerifiedUserRequest } from "@plugins/tasks/plugins/task-request/server";

export type AddTaskRelation = "followup" | "prerequisite";

export interface AddTaskInput {
  title: string;
  description?: string;
  track: TaskTrack;
  start: TaskFilingStart;
  /** The tasks the new one runs after (`after` / `manual`); absent = the
   * grant's `defaultAfter` (the caller's task, or none). An error with `now`. */
  after?: string[];
  /** Single `after` only; absent = `followup`. */
  relation?: AddTaskRelation;
  /** The model an armed task launches with; absent = the grant's model for the
   * track, else the default. An error with `manual`. */
  model?: ModelChoice;
  /** The task runs as a sub-supervisor (`subSupervisorMandate`) — a
   * supervisor of its own subtree that reports back to the caller. Needs the
   * grant's `supervise`. */
  supervise?: boolean;
  /** The user asked for this task: where — checked before anything is
   * written, then recorded with the task. Absent = the filing agent's own
   * (the task's text cannot say otherwise). */
  user_request?: UserRequestCitation;
}

/** `add_task` with `background_supervisor`: file into this background
 * supervisor's backlog (a listed one's id) instead of under the caller's task —
 * needs the grant's `backlog`, and start `manual`. */
export interface BacklogAddTaskInput extends AddTaskInput {
  background_supervisor: string;
}

/**
 * Everything `add_task` reads and writes, as ports: production binds them to
 * the real mutations (mcp-tools.ts); a test binds them to an in-memory store,
 * with the rewire going through the same `rewireOn` logic over an in-memory
 * graph. The filing POLICY — which edges, which marker, which track — is this
 * file's alone.
 */
export interface AddTaskPorts {
  /** The caller's `tasks.file` grant; `null` = not granted. */
  grant(conversationId: string): Promise<TasksFileGrant | null>;
  getConversation(id: string): Promise<{ taskId: string } | null>;
  getTask(id: string): Promise<{ id: string } | null>;
  /** Create the task and, in the same transaction, record the user request
   * it cites (null: none). */
  createTask(
    input: Parameters<typeof createTask>[0],
    userRequest: VerifiedUserRequest | null,
  ): Promise<{ id: string }>;
  inheritLaunchOptions(fromTaskId: string, toTaskId: string): Promise<void>;
  rewire(opts: RewireOptions): Promise<void>;
  /** Plain edges `taskId` → each of `dependsOnIds`, in one batch (a join). */
  addDependencies(taskId: string, dependsOnIds: string[]): Promise<void>;
  armAutoStart(args: {
    taskId: string;
    model: ModelChoice;
    armedFrom: PluginId;
  }): Promise<void>;
  setTrack(taskId: string, track: TaskTrack): Promise<void>;
  /** Whether the caller's mandate grants `watch.children`. */
  watchesChildren(conversationId: string): Promise<boolean>;
  /** The caller watches the task it filed (its subtree's events reach it). */
  watch(taskId: string, conversationId: string): Promise<void>;
  /** The live model catalog the `model` choice is checked against. */
  modelCatalog(): ModelCatalog;
  /** The saved Task filing instructions a refusal describes the grant with. */
  filingPrompts(): FilingPrompts;
  /** Find the user request a filing cites, or throw saying it is not there. */
  verifyUserRequest(
    citation: UserRequestCitation,
    filer: { conversationId: string; taskId: string },
  ): Promise<VerifiedUserRequest>;
  /** File a root task into a background supervisor's backlog (owned by the role,
   * never armed); throws for a role the caller may not name. */
  fileToBacklog(
    filing: {
      title: string;
      description: string | null;
      track: TaskTrack;
      supervisor: string;
      conversationId: string;
      fromTaskId: string;
    },
    /** Recorded in the filing's transaction (null: none). */
    userRequest: VerifiedUserRequest | null,
  ): Promise<{ taskId: string; role: { id: string; name: string } }>;
}

export interface AddTaskResult {
  task_id: string;
  track: TaskTrack;
  start: TaskFilingStart;
  /** The tasks it runs after (empty for `now`). */
  after: string[];
  /** How a single `after` was wired; null otherwise. */
  relation: AddTaskRelation | null;
  group_id: string;
  /** The armed model, or null — a `manual` task is never armed. */
  model: ModelChoice | null;
  /** Set for a sub-supervisor (`supervise`): the mandate it runs under. */
  mandate?: string;
  /** Who asked, as recorded (the cited user request, or the agent). */
  who_asked: string;
  /** Set when `after` was omitted: what the task was wired to instead, in
   * words — so the caller sees a dependency it did not name. */
  after_default?: string;
}

/** What `add_task` answers for a task filed into a background supervisor's backlog. */
export interface BacklogFilingResult {
  task_id: string;
  track: TaskTrack;
  start: "manual";
  /** The background supervisor whose backlog it waits in. */
  background_supervisor: { id: string; name: string };
  note: string;
  /** Who asked, as recorded (the cited user request, or the agent). */
  who_asked: string;
}

/** The saved Task filing instructions (`taskFilingPromptsConfig`). */
export type FilingPrompts = ConfigValues<typeof taskFilingPromptsConfig.fields>;

/** The tracks and start modes a grant allows, as the agent reads them (the
 * tool's live description, every refusal, the Mandate line): the tracks as
 * data, then the user's clause prompts that apply. */
export function describeFilingGrant(
  grant: TasksFileGrant,
  prompts: FilingPrompts,
): string {
  const tracks = TASK_TRACKS.flatMap((track) => {
    const g = grant[track];
    if (!g) return [];
    const model = g.model ? ` (default model ${g.model})` : "";
    return [
      `track "${track}": start ${g.start.map((s) => `"${s}"`).join(" | ")}${model}`,
    ];
  });
  if (tracks.length === 0) return "no track";
  const clauses = [
    grant.defaultAfter === "none"
      ? fillPrompt(taskFilingPromptsConfig, prompts, "defaultAfterNone", {})
      : null,
    grant.backlog === true
      ? fillPrompt(taskFilingPromptsConfig, prompts, "backlog", {})
      : null,
    grant.supervise === true
      ? fillPrompt(taskFilingPromptsConfig, prompts, "supervise", {})
      : null,
  ].filter((c): c is PromptText => c !== null && c.trim() !== "");
  return [...tracks, ...clauses].join("; ");
}

/** Refuse, before anything is written, a filing the grant or the parameters
 * forbid. Returns the model to arm (null for `manual`). */
function checkFiling(
  input: AddTaskInput,
  grant: TasksFileGrant | null,
  catalog: ModelCatalog,
  prompts: FilingPrompts,
): ModelChoice | null {
  if (grant === null)
    throw new Error("Your mandate does not allow filing tasks (`tasks.file`).");
  const trackGrant = grant[input.track];
  if (!trackGrant || !trackGrant.start.includes(input.start)) {
    throw new Error(
      `Your mandate does not allow filing track "${input.track}" with start "${input.start}". ` +
        `It allows: ${describeFilingGrant(grant, prompts)}.`,
    );
  }
  if (input.supervise === true && grant.supervise !== true)
    throw new Error(
      "Your mandate does not allow filing a sub-supervisor (`tasks.file` without `supervise`): drop `supervise` — the task runs as a worker under you.",
    );
  if (input.start === "now" && input.after !== undefined)
    throw new Error(
      '`after` is meaningless with start "now" (filed under your task, no dependency): drop it, or use start "after".',
    );
  if (input.start === "now" && input.relation !== undefined)
    throw new Error('`relation` is meaningless with start "now": drop it.');
  if (input.after !== undefined && input.after.length === 0)
    throw new Error(
      "`after` is empty: omit it for your mandate's default (your own task, or nothing for a supervisor's root), or name the tasks.",
    );
  if (
    input.relation !== undefined &&
    input.after === undefined &&
    grant.defaultAfter === "none"
  )
    throw new Error(
      "`relation` needs an `after`: with none, your task is filed depending on nothing (your own task stays in progress while it runs). Name the task it relates to.",
    );
  if (
    input.relation !== undefined &&
    input.after !== undefined &&
    new Set(input.after).size > 1
  )
    throw new Error(
      "`relation` applies to a single `after` only: several `after` tasks are a join (the new task waits on all of them).",
    );
  if (input.relation === "prerequisite" && input.track !== "main")
    throw new Error(
      'Only a main-track task can be a `prerequisite`: a sidequest would block the main track. File it as a followup, or with track "main" if the current work really must wait for it.',
    );
  if (input.start === "manual") {
    if (input.model !== undefined)
      throw new Error(
        '`model` is meaningless with start "manual": the task is never armed, a person starts it (and picks the model).',
      );
    return null;
  }
  const model = input.model ?? trackGrant.model ?? DEFAULT_MODEL_CHOICE;
  // The tool's schema checks only the id grammar (the catalog is runtime data
  // and an MCP schema is fixed at registration): whether this machine can run
  // the version is checked here, and the refusal lists what can run today.
  assertChoiceLaunchable(model, catalog);
  return model;
}

/**
 * `add_task` with `background_supervisor`: the task goes to that background
 * supervisor's backlog — a root task it owns, never armed, kept apart from the
 * caller's tree — and waits there until one of its sessions adopts it. The track grants do not
 * apply (the `backlog` grant does); it never launches on its own, so `start`
 * must say `manual`, and nothing is wired to it.
 */
export async function fileIntoBacklog(
  input: BacklogAddTaskInput,
  conversationId: string,
  ports: AddTaskPorts,
): Promise<BacklogFilingResult> {
  const grant = await ports.grant(conversationId);
  if (grant?.backlog !== true)
    throw new Error(
      "Your mandate does not allow filing into a background supervisor's backlog (`tasks.file` without `backlog`): drop `background_supervisor`.",
    );
  if (input.start !== "manual")
    throw new Error(
      'A task filed with `background_supervisor` waits in its backlog until one of its sessions adopts it: pass start "manual".',
    );
  if (input.after !== undefined || input.relation !== undefined)
    throw new Error(
      "A task filed with `background_supervisor` sits in no tree, so it runs after nothing: drop `after` / `relation`.",
    );
  if (input.model !== undefined)
    throw new Error(
      "`model` is meaningless with `background_supervisor`: the session that adopts the task picks the model.",
    );
  const conv = await ports.getConversation(conversationId);
  if (!conv) throw new Error(`Unknown conversation "${conversationId}"`);
  const userRequest = await verifyCited(
    input,
    conversationId,
    conv.taskId,
    ports,
  );
  const { taskId, role } = await ports.fileToBacklog(
    {
      title: input.title,
      description: input.description ?? null,
      track: input.track,
      supervisor: input.background_supervisor,
      conversationId,
      fromTaskId: conv.taskId,
    },
    userRequest,
  );
  return {
    task_id: taskId,
    track: input.track,
    start: "manual",
    background_supervisor: role,
    note: `Filed into ${role.name}'s backlog — not under your task, and not in your tree: one of its sessions adopts it.`,
    who_asked: whoAskedNote(userRequest),
  };
}

/** The cited user request, found — or null when none is cited. Run before
 * anything is written: a citation that is not there refuses the filing. */
async function verifyCited(
  input: AddTaskInput,
  conversationId: string,
  taskId: string,
  ports: AddTaskPorts,
): Promise<VerifiedUserRequest | null> {
  if (input.user_request === undefined) return null;
  return ports.verifyUserRequest(input.user_request, {
    conversationId,
    taskId,
  });
}

/** What the result says was recorded about who asked. */
function whoAskedNote(request: VerifiedUserRequest | null): string {
  return request === null
    ? "Recorded as yours (no `user_request`): every reader sees an agent filed it on its own, whatever its text says."
    : `Recorded as the user's request: ${JSON.stringify(request.words)}.`;
}

export async function fileAddTask(
  input: AddTaskInput,
  conversationId: string,
  ports: AddTaskPorts,
): Promise<AddTaskResult> {
  const grant = await ports.grant(conversationId);
  const model = checkFiling(
    input,
    grant,
    ports.modelCatalog(),
    ports.filingPrompts(),
  );

  const conv = await ports.getConversation(conversationId);
  if (!conv) throw new Error(`Unknown conversation "${conversationId}"`);
  const currentTaskId = conv.taskId;
  const userRequest = await verifyCited(
    input,
    conversationId,
    currentTaskId,
    ports,
  );

  // No `after`: the grant says whether the task follows the caller's own
  // (`caller`, the default) or depends on nothing (`none` — a caller whose
  // task stays in progress while what it files runs, a supervisor's root).
  const defaultAfter = grant?.defaultAfter ?? "caller";
  const afterOmitted = input.start !== "now" && input.after === undefined;
  const named =
    input.start === "now"
      ? []
      : (input.after ?? (defaultAfter === "caller" ? [currentTaskId] : []));
  let after: string[] = [];
  if (named.length > 0) {
    const checked = await checkAfterIds(named, {
      exists: async (id) => (await ports.getTask(id)) !== null,
    });
    if (!checked.ok) throw new Error(checked.message);
    after = checked.after;
  }

  const task = await ports.createTask(
    {
      // File the new task under the current task's folder (provenance: spawned
      // while working on it). Display-only — the actual ordering comes from the
      // dependency wiring below, not from this folder.
      folderId: currentTaskId,
      groupId: currentTaskId,
      title: input.title,
      // The agent authored this title deliberately — keep it in the launch prompt.
      titleAuto: false,
      description: input.description ?? null,
      filing: {
        author: { kind: "agent", conversationId },
        filedFrom: asPluginId("tasks"),
      },
      // A sub-supervisor states its own mandate, with the row: it roots its
      // subtree (nearest wins) and its agent never starts as a worker.
      ...(input.supervise === true ? { mandate: subSupervisorMandate } : {}),
    },
    userRequest,
  );

  // A watching caller watches what it files — before anything can launch on
  // it, so the agent starting is already an event the caller hears.
  if (await ports.watchesChildren(conversationId))
    await ports.watch(task.id, conversationId);

  // Snapshot the calling task's inheritable launch options (system prompt,
  // thinking mode, …) onto the subtask so it launches configured like the
  // agent that filed it. Names no option — an option added later is inherited
  // here with no edit. Auto-start and the track are deliberately not among
  // them: both are decided per filing.
  await ports.inheritLaunchOptions(currentTaskId, task.id);

  let relation: AddTaskRelation | null = null;
  const [single] = after;
  if (after.length === 1 && single !== undefined) {
    relation = input.relation ?? "followup";
    await ports.rewire(
      input.track === "main"
        ? // Main track: splice into the chain.
          { newTaskId: task.id, targetId: single, relation }
        : // A sidequest runs after its target but is never spliced into its
          // chain: the target's dependents keep waiting on the target (an
          // empty `selectiveInsertBefore` rewires none).
          {
            newTaskId: task.id,
            targetId: single,
            relation: "followup",
            selectiveInsertBefore: [],
          },
    );
  } else if (after.length > 1) {
    // A join: waits on every named task, splices into no chain.
    await ports.addDependencies(task.id, after);
  }

  // No track row for main — absence is main.
  if (input.track !== "main") await ports.setTrack(task.id, input.track);

  if (model !== null) {
    await ports.armAutoStart({
      taskId: task.id,
      model,
      armedFrom: asPluginId("tasks"),
    });
  }

  return {
    task_id: task.id,
    track: input.track,
    start: input.start,
    after,
    relation,
    group_id: currentTaskId,
    model,
    ...(input.supervise === true ? { mandate: subSupervisorMandate.id } : {}),
    who_asked: whoAskedNote(userRequest),
    ...(afterOmitted
      ? {
          after_default:
            defaultAfter === "caller"
              ? `No \`after\`: it runs after your own task ${currentTaskId} — blocked until that task is done. To have it wait on something else, name it in \`after\`.`
              : `No \`after\`: it depends on nothing — not on your own task ${currentTaskId}, which stays in progress while the tasks you file run${model === null ? "" : ", so it launches now"}.`,
        }
      : {}),
  };
}

import { z } from "zod";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import {
  DEFAULT_MODEL_CHOICE,
  ModelChoiceSchema,
} from "@plugins/conversations/plugins/model-provider/core";
import { tasksFile } from "@plugins/tasks/plugins/tasks-core/core";
import { getTaskTrack } from "@plugins/tasks/plugins/task-track/server";
import {
  granted,
  grantOf,
} from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import { watchTask } from "@plugins/tasks/plugins/orchestration/plugins/watch/server";
import { watchChildren } from "@plugins/tasks/plugins/orchestration/plugins/watch/plugins/capabilities/core";
import { WorkspaceSpecSchema } from "@plugins/conversations/plugins/workspace/core";
import {
  roleActsFor,
  supervisorRole,
} from "@plugins/tasks/plugins/supervisor-roles/core";
import {
  BACKLOG_READ_LIMIT,
  createRole,
  getSupervisorRole,
  listSupervisorRoles,
  roleBacklog,
  roleOfConversation,
  routeRefusal,
  setTaskSupervisorRole,
  supervisorOfTask,
  unknownRoleMessage,
} from "@plugins/tasks/plugins/supervisor-roles/server";
import { formatBacklog, type BacklogLine } from "../../core";
import { BacklogSection } from "./backlog-section";
import { openRoleSession } from "./launch";
import { launchRoleRefusal } from "./launch-refusal";
import {
  adoptIntoSession,
  adoptRefusalMessage,
  type AdoptStart,
} from "./adopt";

function text(t: string) {
  return { content: [{ type: "text" as const, text: t }] };
}

/** The caller's role and session root; throws for a conversation of none
 * (the tools are gated on the role powers, which only a role root has). */
async function callerRole(conversationId: string) {
  const role = await roleOfConversation(conversationId);
  if (role === null)
    throw new Error("This conversation is not a supervisor role's session.");
  return role;
}

export const backlogTool = Mcp.tool({
  name: "backlog",
  when: granted(supervisorRole),
  description: `List your supervisor role's backlog: the tasks filed to the role (by agents, or routed to it) that no session has adopted yet, oldest first — id, track, title, and the task whose agent filed it — then what the role was handed that no task has taken yet (reports its event streams delivered, still without a task). Pass \`query\` to narrow both to what mentions it (an op, a route, a report id): the read to answer "is this already tracked?". Adopt a task into your session with \`adopt_task\`, hand it to another role with \`route_task\`, or drop it with \`drop_task\`.`,
  inputSchema: {
    query: z
      .string()
      .optional()
      .describe(
        "Only the tasks and delivered items whose text holds this (case-insensitive).",
      ),
  },
  async handler(input, { conversationId }) {
    const { roleId } = await callerRole(conversationId);
    const query = input.query?.trim() || null;
    const rows = await roleBacklog(roleId);
    const lines = await Promise.all(
      rows.map(async (r): Promise<BacklogLine> => ({
        taskId: r.id,
        track: await getTaskTrack(r.id),
        status: r.status === "new" ? null : r.status,
        title: r.title,
        filedFrom: r.filedFromTaskId ?? null,
      })),
    );
    const sections = await Promise.all(
      BacklogSection.getContributions().map((s) => s.read(roleId, query)),
    );
    return text(
      [
        formatBacklog(
          query === null ? lines : lines.filter((l) => lineMatches(l, query)),
          {
            limit: BACKLOG_READ_LIMIT,
            cut: rows.length === BACKLOG_READ_LIMIT,
            query,
          },
        ),
        ...sections.filter((s): s is string => s !== null),
      ].join("\n\n"),
    );
  },
});

function lineMatches(l: BacklogLine, query: string): boolean {
  const q = query.toLowerCase();
  return `${l.taskId} ${l.title}`.toLowerCase().includes(q);
}

export const adoptTaskTool = Mcp.tool({
  name: "adopt_task",
  when: granted(supervisorRole),
  description: `Adopt a task from your role's backlog into this session: it moves under your session's root task (your tree — you watch it, as a task you filed) and, by default, is armed, so an agent launches on it once nothing it runs after is pending. Only a task of your own role's backlog (\`backlog\` lists them) that is not held.

To queue it behind running work, pass \`after\` (the task ids it waits on — plain edges, spliced into no chain): the edges are written in the same transaction as the adoption, before it is armed, so it never launches early. \`start: "manual"\` adopts it without arming it (arm it later with \`edit_task start: "armed"\`).`,
  inputSchema: {
    task_id: z.string().min(1).describe("The backlog task to adopt."),
    after: z
      .array(z.string().min(1))
      .min(1)
      .optional()
      .describe(
        "Task ids it runs after (it launches once they are done); absent = none.",
      ),
    start: z
      .enum(["armed", "manual"])
      .optional()
      .describe(
        '"armed" (default): launch on its own once nothing it runs after is pending. "manual": adopted, not armed.',
      ),
    model: ModelChoiceSchema.optional().describe(
      'The model its agent launches with (not with start "manual"); absent = your filing default for its track.',
    ),
  },
  async handler(input, { conversationId }) {
    const { roleId, rootTaskId } = await callerRole(conversationId);
    const taskId = input.task_id.trim();
    if (input.start === "manual" && input.model !== undefined)
      return text(
        '`model` is the model an armed task launches with: drop it, or adopt with start "armed".',
      );
    let start: AdoptStart = { kind: "manual" };
    if (input.start !== "manual") {
      const track = await getTaskTrack(taskId);
      const grant = await grantOf(tasksFile, conversationId);
      start = {
        kind: "armed",
        model: input.model ?? grant?.[track]?.model ?? DEFAULT_MODEL_CHOICE,
      };
    }
    const adopted = await adoptIntoSession({
      taskId,
      roleId,
      rootTaskId,
      start,
      ...(input.after !== undefined ? { after: input.after } : {}),
      afterAdopt: async () => {
        if ((await grantOf(watchChildren, conversationId)) !== null)
          await watchTask(taskId, { kind: "conversation", conversationId });
      },
    });
    if (!adopted.ok)
      return text(
        adoptRefusalMessage(
          taskId,
          adopted.refusal,
          "your role's backlog (`backlog` lists what is)",
        ),
      );
    const waits =
      adopted.after.length > 0
        ? `, running after ${adopted.after.join(", ")}`
        : "";
    return text(
      start.kind === "armed"
        ? `Adopted ${taskId} into your session (under ${rootTaskId})${waits}, armed with ${start.model}.`
        : `Adopted ${taskId} into your session (under ${rootTaskId})${waits}, not armed: arm it with \`edit_task start: "armed"\`.`,
    );
  },
});

export const routeTaskTool = Mcp.tool({
  name: "route_task",
  when: granted(supervisorRole),
  description: `Hand a task of your role's backlog (or of a sub-role's) to another supervisor role: it moves to that role's backlog. \`supervisor\` is a role id. Only a backlog task of your own role or one of its sub-roles — a session's root keeps its role, and an adopted task belongs to its session's tree.`,
  inputSchema: {
    task_id: z.string().min(1).describe("The task to route."),
    supervisor: z
      .string()
      .min(1)
      .describe("The role that owns it from now on."),
  },
  async handler(input, { conversationId }) {
    const { roleId, rootTaskId } = await callerRole(conversationId);
    const taskId = input.task_id.trim();
    const refusal = await routeRefusal(taskId);
    if (taskId === rootTaskId || refusal?.kind === "session-root")
      return text(`${taskId} is a session's root: it keeps its role.`);
    const owner = await supervisorOfTask(taskId);
    if (
      refusal !== null ||
      owner === null ||
      !roleActsFor(roleId, owner, await listSupervisorRoles())
    )
      return text(
        `${taskId} is not in the backlog of your role or one of its sub-roles.`,
      );
    const role = await getSupervisorRole(input.supervisor);
    if (!role) return text(await unknownRoleMessage(input.supervisor));
    await setTaskSupervisorRole(taskId, role.id);
    return text(`Routed ${taskId} to ${role.id}.`);
  },
});

export const createRoleTool = Mcp.tool({
  name: "create_role",
  when: granted(supervisorRole),
  description: `Create a sub-role of your supervisor role: a new long-lived supervisor role under yours, with its own backlog and sessions. It is listed (agents can file to it with \`add_task\` \`supervisor\`), runs in your role's workspace (its project) unless you pass its own \`workspace\`, and you manage its work as your own. Launch its first session with \`launch_role_session\`. Answers the new role's id.`,
  inputSchema: {
    name: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .describe("The role's name, unique among all roles (case-insensitive)."),
    description: z
      .string()
      .describe(
        "What belongs to it: what agents read in the roles list to decide where to file.",
      ),
    prompt: z
      .string()
      .describe("The brief each of its sessions is launched with."),
    workspace: WorkspaceSpecSchema.optional().describe(
      "Where its work runs; absent: your role's (inherited, so it follows yours).",
    ),
  },
  async handler(input, { conversationId }) {
    const { roleId } = await callerRole(conversationId);
    const created = await createRole({
      name: input.name,
      description: input.description,
      prompt: input.prompt,
      listed: true,
      parentRoleId: roleId,
      ...(input.workspace !== undefined ? { workspace: input.workspace } : {}),
    });
    if (!created.ok) return text(created.message);
    return text(
      `Created ${created.id} (${input.name}), a sub-role of ${roleId}. Launch a session of it with \`launch_role_session\`.`,
    );
  },
});

export const launchRoleSessionTool = Mcp.tool({
  name: "launch_role_session",
  when: granted(supervisorRole),
  description: `Open the live session of one of your sub-roles (or of theirs), launching one when none is live: a root task owned by that role, its brief the role's prompt, then its pending hand-off, then your \`brief\`, running in the role's workspace. A role has one live session: when one is live it is answered as it is (your brief is not sent — message it instead).`,
  inputSchema: {
    role_id: z.string().min(1).describe("The sub-role's id."),
    brief: z
      .string()
      .optional()
      .describe(
        "What this session is for, appended to the role's prompt (only for a session this call launches).",
      ),
    model: ModelChoiceSchema.optional().describe(
      "The model its session launches with; absent = your filing default.",
    ),
  },
  async handler(input, { conversationId }) {
    const { roleId } = await callerRole(conversationId);
    const targetId = input.role_id.trim();
    const refusal = launchRoleRefusal(
      roleId,
      targetId,
      await listSupervisorRoles(),
    );
    if (refusal !== null) return text(refusal);
    const role = await getSupervisorRole(targetId);
    if (!role) return text(await unknownRoleMessage(targetId));
    const grant = await grantOf(tasksFile, conversationId);
    const model = input.model ?? grant?.main?.model ?? DEFAULT_MODEL_CHOICE;
    const opened = await openRoleSession(role, model, input.brief);
    if (
      opened.started &&
      (await grantOf(watchChildren, conversationId)) !== null
    )
      await watchTask(opened.taskId, { kind: "conversation", conversationId });
    return text(
      opened.started
        ? `Launched ${role.name}'s session ${opened.taskId} with ${model}.`
        : `${role.name}'s session ${opened.taskId} is already live: nothing launched, your brief not sent.`,
    );
  },
});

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
import { backgroundSupervisor } from "@plugins/tasks/plugins/background-supervisors/core";
import {
  BACKLOG_READ_LIMIT,
  getBackgroundSupervisor,
  roleBacklog,
  roleOfConversation,
  routeRefusal,
  setTaskBackgroundSupervisor,
  supervisorOfTask,
  unknownRoleMessage,
} from "@plugins/tasks/plugins/background-supervisors/server";
import { formatBacklog, type BacklogLine } from "../../core";
import { BacklogSection } from "./backlog-section";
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
    throw new Error(
      "This conversation is not a background supervisor's session.",
    );
  return role;
}

export const backlogTool = Mcp.tool({
  name: "backlog",
  when: granted(backgroundSupervisor),
  description: `List your background supervisor's backlog: the tasks filed to it (by agents, or routed to it) that no session has adopted yet, oldest first — id, track, title, and the task whose agent filed it — then what it was handed that no task has taken yet (reports its event streams delivered, still without a task). Pass \`query\` to narrow both to what mentions it (an op, a route, a report id): the read to answer "is this already tracked?". Adopt a task into your session with \`adopt_task\`, hand it to another role with \`route_task\`, or drop it with \`drop_task\`.`,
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
  when: granted(backgroundSupervisor),
  description: `Adopt a task from your background supervisor's backlog into this session: it moves under your session's root task (your tree — you watch it, as a task you filed) and, by default, is armed, so an agent launches on it once nothing it runs after is pending. Only a task of your own backlog (\`backlog\` lists them) that is not held.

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
  when: granted(backgroundSupervisor),
  description: `Hand a task of your backlog to another background supervisor: it moves to that one's backlog. \`background_supervisor\` is its id (\`srole-…\`). Only a backlog task of your own background supervisor — a session's root keeps its owner, and an adopted task belongs to your session's tree.`,
  inputSchema: {
    task_id: z.string().min(1).describe("The task to route."),
    background_supervisor: z
      .string()
      .min(1)
      .describe("The background supervisor that owns it from now on."),
  },
  async handler(input, { conversationId }) {
    const { roleId, rootTaskId } = await callerRole(conversationId);
    const taskId = input.task_id.trim();
    const refusal = await routeRefusal(taskId);
    if (taskId === rootTaskId || refusal?.kind === "session-root")
      return text(
        `${taskId} is a session's root: it keeps its background supervisor.`,
      );
    if (refusal !== null || (await supervisorOfTask(taskId)) !== roleId)
      return text(`${taskId} is not in your backlog.`);
    const role = await getBackgroundSupervisor(input.background_supervisor);
    if (!role)
      return text(await unknownRoleMessage(input.background_supervisor));
    await setTaskBackgroundSupervisor(taskId, role.id);
    return text(`Routed ${taskId} to ${role.id}.`);
  },
});

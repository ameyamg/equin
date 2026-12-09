import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  notInArray,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  readingKeySql,
  renderOpSql,
} from "@plugins/network/plugins/live/plugins/filter/server";
import { db, type DbExecutor } from "@plugins/database/server";
import type { EmitTx } from "@plugins/infra/plugins/events/server";
import {
  asPluginId,
  type PluginId,
} from "@plugins/framework/plugins/plugin-id/core";
import {
  _tasks,
  createTask,
  getTaskDependencyIds,
  listDependentIds,
  nearestMandate,
  removeTaskDependency,
  setMandate,
  tasksView,
  updateTask,
} from "@plugins/tasks/plugins/tasks-core/server";
import type {
  TaskAuthor,
  TaskStatus,
} from "@plugins/tasks/plugins/tasks-core/core";
import { interactiveMandate } from "@plugins/tasks/plugins/mandate-presets/core";
import type { TaskTrack } from "@plugins/tasks/plugins/task-track/core";
import { setTaskTrack } from "@plugins/tasks/plugins/task-track/server";
import { conversationMandate } from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import { parseWorkspaceSpec } from "@plugins/conversations/plugins/workspace/server";
import {
  setTaskWorkspace,
  stateTaskWorkspace,
} from "@plugins/conversations/plugins/workspace/plugins/launch-option/server";
import type { SavedSymbolName } from "@plugins/ui/plugins/icons/core";
import {
  BACKLOG_STATUSES,
  effectiveRoleWorkspace,
  ENDED_SESSION_STATUSES,
  roleAncestors,
  SUPERVISOR_ROLES_MAX,
  supervisorRoleIdKind,
  supervisorRoleMandate,
  type SupervisorRole,
} from "../../core";
import {
  _supervisorRoles,
  supervisorRolesEntity,
  tasksSupervisor,
} from "./tables";
import {
  supervisorRoleBacklogArrived,
  supervisorRoleIconStale,
  supervisorRolesListingChanged,
} from "./tables-events";

/** Emit the backlog arrival on `exec`'s transaction, so it commits (or rolls
 * back) with the owner row. Same PgTransaction ⇄ EmitTx cast as tasks-core's
 * own emits. */
async function emitBacklogArrived(
  taskId: string,
  roleId: string,
  actorConversationId: string | null,
  exec: DbExecutor,
): Promise<void> {
  await supervisorRoleBacklogArrived.emit(
    { taskId, roleId, actorConversationId },
    exec === db ? undefined : { tx: exec as EmitTx },
  );
}

const parseRole = (row: unknown): SupervisorRole =>
  supervisorRolesEntity.schema.parse(row);

export async function listSupervisorRoles(
  exec: DbExecutor = db,
): Promise<SupervisorRole[]> {
  const rows = await exec
    .select()
    .from(_supervisorRoles)
    // As the live set orders them: names as people read them.
    .orderBy(
      asc(readingKeySql(sql`${_supervisorRoles.name}`)),
      asc(_supervisorRoles.id),
    );
  return rows.map(parseRole);
}

export async function getSupervisorRole(
  id: string,
  exec: DbExecutor = db,
): Promise<SupervisorRole | null> {
  const [row] = await exec
    .select()
    .from(_supervisorRoles)
    .where(eq(_supervisorRoles.id, supervisorRoleIdKind.key(id)))
    .limit(1);
  return row ? parseRole(row) : null;
}

/**
 * Where role `roleId`'s work runs: its own workspace, else the nearest
 * ancestor role's, else `null` (the worktree) — `effectiveRoleWorkspace` over
 * the whole set. What its session roots and backlog filings are given.
 */
export async function roleWorkspace(
  roleId: string,
  exec: DbExecutor = db,
): Promise<WorkspaceSpec | null> {
  return effectiveRoleWorkspace(roleId, await listSupervisorRoles(exec));
}

/**
 * Role `roleId`'s effective workspace, checked: one no task can launch in
 * any more — a project removed from Settings since the role named it — is
 * refused with a message naming the role (and the ancestor role it is
 * inherited from) and where to fix it, rather than a bare "Unknown project"
 * surfacing inside an unrelated filing.
 */
async function checkedRoleWorkspace(
  roleId: string,
  exec: DbExecutor,
): Promise<WorkspaceSpec | null> {
  const roles = await listSupervisorRoles(exec);
  const ws = effectiveRoleWorkspace(roleId, roles);
  if (ws === null) return null;
  const parsed = parseRoleWorkspace(ws);
  if (parsed.ok) return parsed.spec;
  const role = roles.find((r) => r.id === roleId);
  const name = role?.name ?? roleId;
  const stater = role?.workspace
    ? null
    : roleAncestors(roleId, roles).find((r) => r.workspace);
  const from = stater ? ` (inherited from role "${stater.name}")` : "";
  const fixIn = stater?.name ?? name;
  throw new Error(
    ws.kind === "repo"
      ? `Supervisor role "${name}" runs its work in project "${ws.project}"${from}, which was removed from Settings → Config → projects. Pick the role's project again in Supervisor roles → ${fixIn} → Project, or register the repository again.`
      : `Supervisor role "${name}"${from}: ${parsed.message}. Pick its workspace again in Supervisor roles → ${fixIn} → Project.`,
  );
}

/**
 * THE write of a task's owning role (`null`: none) — behind filing into a
 * backlog, handing a task to one, routing it and a session's root. Whenever
 * the owner changes (or `rerooted`: the task was just moved to the root,
 * leaving whatever it inherited), the task's workspace row becomes the new
 * role's effective workspace — the worktree stated explicitly when the role
 * names it — or is cleared when the role has none, so a task never keeps the
 * old role's project. Tasks below it resolve it up their chain
 * (launch-option's `resolveTaskWorkspace`). `filedFromTaskId` `undefined`
 * keeps the one stored. Answers whether the owner changed.
 */
async function writeTaskOwner(
  taskId: string,
  roleId: string | null,
  opts: { filedFromTaskId?: string | null; rerooted?: true },
  exec: DbExecutor,
): Promise<{ changed: boolean }> {
  const existing = await tasksSupervisor.get(taskId, exec);
  if (roleId === null) await tasksSupervisor.delete(taskId, exec);
  else
    await tasksSupervisor.upsert(
      taskId,
      {
        supervisor: roleId,
        filedFromTaskId:
          opts.filedFromTaskId === undefined
            ? (existing?.filedFromTaskId ?? null)
            : opts.filedFromTaskId,
      },
      exec,
    );
  const changed = (existing?.supervisor ?? null) !== roleId;
  if (changed || opts.rerooted) {
    const ws =
      roleId === null ? null : await checkedRoleWorkspace(roleId, exec);
    if (ws === null) await setTaskWorkspace(taskId, null, exec);
    else await stateTaskWorkspace(taskId, ws, exec);
  }
  return { changed };
}

/**
 * A role's workspace as stored: parsed through its kind (an unknown project
 * or scratch profile is refused), or the refusal's message.
 */
export function parseRoleWorkspace(
  spec: WorkspaceSpec,
): { ok: true; spec: WorkspaceSpec } | { ok: false; message: string } {
  try {
    return { ok: true, spec: parseWorkspaceSpec(spec) };
  } catch (err) {
    if (!(err instanceof Error)) throw err;
    return {
      ok: false,
      message: `Cannot run a role's work in this workspace: ${err.message}`,
    };
  }
}

export interface CreateRoleInput {
  name: string;
  description?: string;
  prompt?: string;
  /** Absent: listed. */
  listed?: boolean;
  /** A person's pick (never re-picked); absent: Haiku picks one. */
  icon?: SavedSymbolName;
  /** The role this one is a sub-role of; absent: a top-level role. */
  parentRoleId?: string;
  /** Where its work runs; absent: inherited from its parent (else the worktree). */
  workspace?: WorkspaceSpec;
}

/**
 * Create a role — THE create, behind the endpoint and a supervisor's
 * `create_role`. One transaction holding the roles table's lock (the cap
 * reads the whole set; the name check must see every create): refused for a
 * name another role has (case-insensitive), past `SUPERVISOR_ROLES_MAX`, an
 * unknown parent, or a workspace no task could launch in. Emits the icon
 * pick (unless a person picked one) and, for a listed role, the listing
 * change.
 */
export async function createRole(
  input: CreateRoleInput,
  exec: DbExecutor = db,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  let workspace: WorkspaceSpec | null = null;
  if (input.workspace !== undefined) {
    const parsed = parseRoleWorkspace(input.workspace);
    if (!parsed.ok) return parsed;
    workspace = parsed.spec;
  }
  const id = supervisorRoleIdKind.mint();
  const listed = input.listed ?? true;
  return exec.transaction(async (tx) => {
    // Serialize creates: the cap and the name check read the whole set.
    await tx.execute(
      sql`LOCK TABLE ${_supervisorRoles} IN SHARE ROW EXCLUSIVE MODE`,
    );
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(_supervisorRoles);
    if (n >= SUPERVISOR_ROLES_MAX)
      return {
        ok: false as const,
        message: `At most ${SUPERVISOR_ROLES_MAX} supervisor roles: delete one first.`,
      };
    const [named] = await tx
      .select({ id: _supervisorRoles.id })
      .from(_supervisorRoles)
      .where(sql`lower(${_supervisorRoles.name}) = lower(${input.name})`)
      .limit(1);
    if (named)
      return {
        ok: false as const,
        message: `A supervisor role is already named "${input.name}".`,
      };
    if (
      input.parentRoleId !== undefined &&
      (await getSupervisorRole(input.parentRoleId, tx)) === null
    )
      return {
        ok: false as const,
        message: `No supervisor role "${input.parentRoleId}" to be the parent.`,
      };
    await tx.insert(_supervisorRoles).values({
      id,
      name: input.name,
      description: input.description ?? "",
      prompt: input.prompt ?? "",
      listed,
      icon: input.icon ?? null,
      iconByUser: input.icon !== undefined,
      parentRoleId:
        input.parentRoleId === undefined
          ? null
          : supervisorRoleIdKind.key(input.parentRoleId),
      workspace,
    });
    if (input.icon === undefined)
      await supervisorRoleIconStale.emit({ roleId: id }, { tx });
    if (listed)
      await supervisorRolesListingChanged.emit({ roleId: id }, { tx });
    return { ok: true as const, id };
  });
}

/** How a role reads in a list an agent gets: its name and id. */
function describeRoles(roles: readonly SupervisorRole[]): string {
  return roles.length === 0
    ? "none"
    : roles.map((r) => `"${r.id}" (${r.name})`).join(", ");
}

/**
 * The refusal for a role id that names no role, naming the listed roles as
 * they are NOW — an agent's system prompt lists them as they were at its
 * spawn, so a stale id is answered with the live list rather than misrouted.
 */
export async function unknownRoleMessage(ref: string): Promise<string> {
  const listed = (await listSupervisorRoles()).filter((r) => r.listed);
  return `No supervisor role "${ref}". The listed roles now: ${describeRoles(listed)}.`;
}

/**
 * The role a filing names: a LISTED role's id. Anything else throws, naming
 * what may be named.
 */
export async function resolveFilingRole(ref: string): Promise<SupervisorRole> {
  const roles = await listSupervisorRoles();
  const listed = roles.filter((r) => r.listed);
  const role = listed.find((r) => r.id === ref);
  if (!role)
    throw new Error(
      `No listed supervisor role "${ref}". Name one of: ${describeRoles(listed)}.`,
    );
  return role;
}

/** The role that owns `taskId`, or `null` for none. */
export async function supervisorOfTask(
  taskId: string,
  exec: DbExecutor = db,
): Promise<string | null> {
  const [row] = await exec
    .select({ supervisor: tasksSupervisor.table.supervisor })
    .from(tasksSupervisor.table)
    .where(eq(tasksSupervisor.table.taskId, taskId))
    .limit(1);
  return row?.supervisor ?? null;
}

/**
 * Route `taskId` to `roleId` (`null`: no role). The role must exist. Its
 * workspace follows the owner ({@link writeTaskOwner}).
 */
export async function setTaskSupervisorRole(
  taskId: string,
  roleId: string | null,
  exec: DbExecutor = db,
): Promise<void> {
  const { changed } = await writeTaskOwner(taskId, roleId, {}, exec);
  // A new owner hears of it (a session root's own write too: the source
  // keeps only a task really in the backlog).
  if (roleId !== null && changed)
    await emitBacklogArrived(taskId, roleId, null, exec);
}

/**
 * The role a conversation's session works for: its mandate root's
 * `supervisor`, when that mandate is a role's. `null` for any other
 * conversation. A role mandate root with no role throws — its powers would
 * silently scope to nothing.
 */
export async function roleOfConversation(
  conversationId: string,
): Promise<{ roleId: string; rootTaskId: string } | null> {
  const mandate = await conversationMandate(conversationId);
  if (mandate.kind === "none" || mandate.mandateId !== supervisorRoleMandate.id)
    return null;
  const roleId = await supervisorOfTask(mandate.rootTaskId);
  if (roleId === null)
    throw new Error(
      `Task ${mandate.rootTaskId} states the supervisor-role mandate but no supervisor role owns it (tasks_ext_supervisor).`,
    );
  return { roleId, rootTaskId: mandate.rootTaskId };
}

export interface RoleTaskRow {
  id: string;
  title: string;
  status: TaskStatus;
  createdAt: Date;
  filedFromTaskId: string | null;
}

/** The most backlog rows one read returns (the oldest first). */
export const BACKLOG_READ_LIMIT = 200;

/**
 * Every task role `roleId` owns that is not one of its session roots (its
 * backlog candidates, at any depth) — `roleBacklogWhere`'s owner and mandate
 * clauses, over `tasksView` joined to `_tasks` and the owner table. The
 * mandate clause is the filter language's own `ne` (a complement: NULL
 * kept), the pane's semantics — a task a person routed stays nested in its
 * tree and states no mandate, and a plain SQL `<>` would drop it.
 */
function roleNonSessionTasks(roleId: string): SQL | undefined {
  return and(
    eq(tasksSupervisor.table.supervisor, roleId),
    renderOpSql(
      "ne",
      "text",
      sql`${_tasks.mandateRef}`,
      supervisorRoleMandate.id,
    ),
  );
}

/**
 * Role `roleId`'s backlog as a SQL condition (`roleBacklogWhere`, server
 * side): the ONE predicate every server read of it uses — the backlog read,
 * the arrival notice's check, adopt. Over `tasksView` joined to `_tasks`
 * and `tasksSupervisor.table` on the task id.
 */
export function roleBacklogSql(roleId: string): SQL | undefined {
  return and(
    roleNonSessionTasks(roleId),
    inArray(tasksView.status, [...BACKLOG_STATUSES]),
  );
}

/** The role's session roots, or every other task it owns (its backlog
 * candidates, at any depth) — `roleSessionsWhere` / `roleBacklogWhere`. */
function roleTasks(roleId: string, sessions: boolean) {
  return sessions
    ? and(
        eq(tasksSupervisor.table.supervisor, roleId),
        isNull(tasksView.folderId),
        eq(_tasks.mandateRef, supervisorRoleMandate.id),
      )
    : roleNonSessionTasks(roleId);
}

async function roleRootRows(
  roleId: string,
  sessions: boolean,
  statuses: { in: readonly TaskStatus[] } | { notIn: readonly TaskStatus[] },
  order: "oldest" | "newest",
  limit: number,
  exec: DbExecutor,
): Promise<RoleTaskRow[]> {
  return exec
    .select({
      id: tasksView.id,
      title: tasksView.title,
      status: tasksView.status,
      createdAt: tasksView.createdAt,
      filedFromTaskId: tasksSupervisor.table.filedFromTaskId,
    })
    .from(tasksView)
    .innerJoin(_tasks, eq(_tasks.id, tasksView.id))
    .innerJoin(
      tasksSupervisor.table,
      eq(tasksSupervisor.table.taskId, tasksView.id),
    )
    .where(
      and(
        roleTasks(roleId, sessions),
        "in" in statuses
          ? inArray(tasksView.status, [...statuses.in])
          : notInArray(tasksView.status, [...statuses.notIn]),
      ),
    )
    .orderBy(
      order === "oldest" ? asc(tasksView.createdAt) : desc(tasksView.createdAt),
    )
    .limit(limit);
}

/** Role `roleId`'s backlog, oldest first (`roleBacklogWhere`, server side). */
export function roleBacklog(
  roleId: string,
  exec: DbExecutor = db,
): Promise<RoleTaskRow[]> {
  return roleRootRows(
    roleId,
    false,
    { in: BACKLOG_STATUSES },
    "oldest",
    BACKLOG_READ_LIMIT,
    exec,
  );
}

/** Role `roleId`'s live session root, or `null` when none is live. */
export async function liveSessionOf(
  roleId: string,
  exec: DbExecutor = db,
): Promise<RoleTaskRow | null> {
  // Filtered in SQL, newest first: however many sessions the role has had,
  // the live one is found (`isLiveSessionStatus`'s rule, as a query).
  const [live] = await roleRootRows(
    roleId,
    true,
    { notIn: ENDED_SESSION_STATUSES },
    "newest",
    1,
    exec,
  );
  return live ?? null;
}

/** Role `roleId`'s most recently created ended session, or `null` — the one
 * whose pending hand-off its next launch takes. */
export async function newestEndedSessionOf(
  roleId: string,
  exec: DbExecutor = db,
): Promise<RoleTaskRow | null> {
  const [ended] = await roleRootRows(
    roleId,
    true,
    { in: ENDED_SESSION_STATUSES },
    "newest",
    1,
    exec,
  );
  return ended ?? null;
}

export interface BacklogFiling {
  title: string;
  description: string | null;
  track: TaskTrack;
  /** A listed role's id. */
  supervisor: string;
  /** The filing agent's conversation and task. */
  conversationId: string;
  fromTaskId: string;
}

/**
 * File a task into a role's backlog: a ROOT task (it sits in no tree, so it
 * waits for whichever session adopts it), stating the interactive mandate —
 * every root names one, and a person launching it by hand gets an ordinary
 * agent — owned by the role, never armed. The filer's task is kept on it
 * (`filedFromTaskId`). One transaction.
 */
export async function fileToBacklog(
  filing: BacklogFiling,
): Promise<{ taskId: string; role: SupervisorRole }> {
  const role = await resolveFilingRole(filing.supervisor);
  const taskId = await db.transaction((tx) =>
    insertBacklogTask(
      {
        role,
        title: filing.title,
        description: filing.description,
        track: filing.track,
        author: { kind: "agent", conversationId: filing.conversationId },
        filedFrom: asPluginId("tasks.supervisor-roles"),
        filedFromTaskId: filing.fromTaskId,
      },
      tx,
    ),
  );
  return { taskId, role };
}

/**
 * File a task into `roleId`'s backlog on the system's behalf (no agent filed
 * it — e.g. a role's events, with no live session to tell): the same root
 * task {@link fileToBacklog} files, any role (listed or not), on `exec`.
 */
export async function fileSystemBacklogTask(
  filing: {
    roleId: string;
    title: string;
    description: string | null;
    filedFrom: PluginId;
  },
  exec: DbExecutor,
): Promise<string> {
  const role = await getSupervisorRole(filing.roleId, exec);
  if (!role) throw new Error(`No supervisor role "${filing.roleId}".`);
  return insertBacklogTask(
    {
      role,
      title: filing.title,
      description: filing.description,
      track: "main",
      author: { kind: "system" },
      filedFrom: filing.filedFrom,
      filedFromTaskId: null,
    },
    exec,
  );
}

async function insertBacklogTask(
  f: {
    role: SupervisorRole;
    title: string;
    description: string | null;
    track: TaskTrack;
    author: TaskAuthor;
    filedFrom: PluginId;
    filedFromTaskId: string | null;
  },
  exec: DbExecutor,
): Promise<string> {
  const task = await createTask(
    {
      mandate: interactiveMandate,
      title: f.title,
      // The filer authored this title deliberately — keep it in the prompt.
      titleAuto: false,
      description: f.description,
      filing: { author: f.author, filedFrom: f.filedFrom },
    },
    exec,
  );
  // A backlog task is a root: it runs where its role's work runs.
  await writeTaskOwner(
    task.id,
    f.role.id,
    { filedFromTaskId: f.filedFromTaskId },
    exec,
  );
  await setTaskTrack(task.id, f.track, exec);
  await emitBacklogArrived(
    task.id,
    f.role.id,
    f.author.kind === "agent" ? f.author.conversationId : null,
    exec,
  );
  return task.id;
}

/**
 * Hand an existing task to a listed role's backlog — the task an agent filed
 * earlier, now passed on rather than filed anew. It ends exactly as a
 * {@link fileToBacklog} filing does: a ROOT stating the interactive mandate,
 * depending on nothing, owned by the role (the handing agent's task kept as
 * `filedFromTaskId`), and the role hears it arrive. Refused (nothing written)
 * when the role is not listed, the task cannot change owner
 * (`routeRefusal`: it ran, or a session owns it), or other tasks run after it
 * (they would wait on a backlog — their owners detach them first). The
 * caller disarms an armed task on the same `exec` first: a backlog task is
 * never armed. Run on the caller's transaction.
 */
export async function handOffToBacklog(
  handOff: {
    taskId: string;
    /** A listed role's id. */
    supervisor: string;
    /** The handing agent's conversation and task. */
    conversationId: string;
    fromTaskId: string;
  },
  exec: DbExecutor,
): Promise<
  { ok: true; role: SupervisorRole } | { ok: false; message: string }
> {
  const { taskId } = handOff;
  const listed = (await listSupervisorRoles(exec)).filter((r) => r.listed);
  const role = listed.find((r) => r.id === handOff.supervisor);
  if (!role)
    return {
      ok: false,
      message: `No listed supervisor role "${handOff.supervisor}". Name one of: ${describeRoles(listed)}.`,
    };
  const refusal = await routeRefusal(taskId, exec);
  if (refusal !== null)
    return {
      ok: false,
      message:
        refusal.kind === "not-found"
          ? `No task ${taskId}.`
          : refusal.kind === "has-run"
            ? `${taskId} has already run (${refusal.status}) — only a task no agent has run can enter a backlog.`
            : `${taskId} belongs to a supervisor session — it cannot be handed to another role.`,
    };
  const dependents = await listDependentIds(taskId, exec);
  if (dependents.length > 0)
    return {
      ok: false,
      message: `${dependents.join(", ")} run${dependents.length === 1 ? "s" : ""} after ${taskId}: a backlog task depends on nothing and nothing waits on it. Detach ${dependents.length === 1 ? "it" : "them"} first (\`edit_task\` \`remove_after\` on ${dependents.length === 1 ? "it" : "each"}), or drop ${taskId} instead.`,
    };
  for (const dep of await getTaskDependencyIds(taskId, exec))
    await removeTaskDependency(taskId, dep, exec);
  await updateTask(taskId, { folderId: null }, exec);
  await setMandate(taskId, interactiveMandate, exec);
  // Now a root: it runs where its new role's work runs, never where its old
  // tree or owner did.
  await writeTaskOwner(
    taskId,
    role.id,
    { filedFromTaskId: handOff.fromTaskId, rerooted: true },
    exec,
  );
  await emitBacklogArrived(taskId, role.id, handOff.conversationId, exec);
  return { ok: true, role };
}

/** Whether `taskId` waits in role `roleId`'s backlog now: a task it owns (at
 * any depth), not a session root, that has not run (`roleBacklogWhere`'s
 * rule). */
export async function isInRoleBacklog(
  taskId: string,
  roleId: string,
  exec: DbExecutor = db,
): Promise<boolean> {
  const [row] = await exec
    .select({ id: tasksView.id })
    .from(tasksView)
    .innerJoin(_tasks, eq(_tasks.id, tasksView.id))
    .innerJoin(
      tasksSupervisor.table,
      eq(tasksSupervisor.table.taskId, tasksView.id),
    )
    .where(and(eq(tasksView.id, taskId), roleBacklogSql(roleId)))
    .limit(1);
  return row !== undefined;
}

/** Whether `taskId` is a role session's root: it states the supervisor-role
 * mandate itself (filed at the root, or since dragged under a folder) — its
 * role is fixed: the session works for it, and the mandate needs it. */
export async function isSessionRoot(
  taskId: string,
  exec: DbExecutor = db,
): Promise<boolean> {
  const [row] = await exec
    .select({ id: _tasks.id })
    .from(_tasks)
    .where(
      and(
        eq(_tasks.id, taskId),
        eq(_tasks.mandateRef, supervisorRoleMandate.id),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** Why a task's owner cannot be changed (`routeRefusal`). */
export type RouteRefusal =
  | { kind: "not-found" }
  | { kind: "session-root" }
  | { kind: "in-session"; rootTaskId: string }
  | { kind: "has-run"; status: TaskStatus };

/**
 * Whether `taskId`'s owner may be changed — the ONE rule behind the route
 * endpoint and the `route_task` tool. Routing puts a task in a backlog, and a
 * backlog holds only tasks no agent has run (`BACKLOG_STATUSES`): a task that
 * ran keeps its owner. A session's root keeps its role (`isSessionRoot`),
 * and a task inside a session's tree (an adopted one, queued to start there)
 * belongs to that session.
 */
export async function routeRefusal(
  taskId: string,
  exec: DbExecutor = db,
): Promise<RouteRefusal | null> {
  const [row] = await exec
    .select({ status: tasksView.status, mandateRef: _tasks.mandateRef })
    .from(tasksView)
    .innerJoin(_tasks, eq(_tasks.id, tasksView.id))
    .where(eq(tasksView.id, taskId))
    .limit(1);
  if (!row) return { kind: "not-found" };
  if (row.mandateRef === supervisorRoleMandate.id)
    return { kind: "session-root" };
  const nearest = await nearestMandate(taskId, exec);
  if (
    nearest.kind === "found" &&
    nearest.mandateId === supervisorRoleMandate.id
  )
    return { kind: "in-session", rootTaskId: nearest.rootTaskId };
  if (!(BACKLOG_STATUSES as readonly TaskStatus[]).includes(row.status))
    return { kind: "has-run", status: row.status };
  return null;
}

/**
 * Serializes everything that starts or ends a role's sessions on `exec`'s
 * transaction: a launch (one live session per role) and the role's delete.
 */
export async function lockRoleSessions(
  roleId: string,
  exec: DbExecutor,
): Promise<void> {
  await exec.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${`supervisor-role-session:${roleId}`}))`,
  );
}

/** Why a role could not be deleted. */
export type RoleDeleteRefusal =
  | { kind: "sub-roles"; count: number }
  | { kind: "live-session"; taskId: string }
  | { kind: "backlog"; count: number };

/**
 * Delete role `roleId` on `tx`, releasing what it owns. Refused while it has
 * sub-roles (delete them first — the self-FK is RESTRICT), or while work
 * waits on it or runs for it: a live session (end it first), or a backlog
 * (route it to another role first). Otherwise its ended sessions and the
 * other roots it owns are RELEASED, not deleted: each task stating the
 * supervisor-role mandate itself (an ended session's root) states the
 * interactive mandate instead — the role mandate needs a role, and a
 * resumed session has none to work for any more — and every owner row
 * goes, then the role. The tasks, their trees and their conversations stay.
 */
export async function deleteRoleReleasing(
  roleId: string,
  tx: DbExecutor,
): Promise<RoleDeleteRefusal | null> {
  await lockRoleSessions(roleId, tx);
  const [{ n: subRoles } = { n: 0 }] = await tx
    .select({ n: count() })
    .from(_supervisorRoles)
    .where(eq(_supervisorRoles.parentRoleId, supervisorRoleIdKind.key(roleId)));
  if (subRoles > 0) return { kind: "sub-roles", count: subRoles };
  const live = await liveSessionOf(roleId, tx);
  if (live) return { kind: "live-session", taskId: live.id };
  const backlog = await roleBacklog(roleId, tx);
  if (backlog.length > 0) return { kind: "backlog", count: backlog.length };
  const sessionRoots = await tx
    .select({ id: _tasks.id })
    .from(_tasks)
    .innerJoin(
      tasksSupervisor.table,
      eq(tasksSupervisor.table.taskId, _tasks.id),
    )
    .where(
      and(
        eq(tasksSupervisor.table.supervisor, roleId),
        eq(_tasks.mandateRef, supervisorRoleMandate.id),
      ),
    );
  for (const { id } of sessionRoots)
    await setMandate(id, interactiveMandate, tx);
  await tx
    .delete(tasksSupervisor.table)
    .where(eq(tasksSupervisor.table.supervisor, roleId));
  await tx
    .delete(_supervisorRoles)
    .where(eq(_supervisorRoles.id, supervisorRoleIdKind.key(roleId)));
  return null;
}

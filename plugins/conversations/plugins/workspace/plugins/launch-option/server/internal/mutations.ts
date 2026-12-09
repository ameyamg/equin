import { sql } from "drizzle-orm";
import { z } from "zod";
import { HttpError } from "@plugins/infra/plugins/endpoints/core";
import { db, type DbExecutor } from "@plugins/database/server";
import { executeRows } from "@plugins/database/plugins/sql-rows/core";
import { _tasks } from "@plugins/tasks/plugins/tasks-core/server";
import {
  DEFAULT_WORKSPACE,
  WORKSPACE_KINDS,
  WorkspaceSpecSchema,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";
import { parseWorkspaceSpec } from "@plugins/conversations/plugins/workspace/server";
import { tasksWorkspace } from "./tables";
import {
  resolveStatedWorkspace,
  resolveStatedWorkspaceSource,
  type StatedWorkspace,
} from "./resolve-stated";
import type { ResolvedTaskWorkspace } from "../../shared/schemas";

/**
 * The workspace a task STATES — its own row, the worktree when unset. What
 * the task detail edits and a hand-off carries; never what a launch runs in
 * (that is {@link resolveTaskWorkspace}).
 */
export async function getTaskWorkspace(
  taskId: string,
  exec: DbExecutor = db,
): Promise<WorkspaceSpec> {
  const row = await tasksWorkspace.get(taskId, exec);
  return row ? row.spec : DEFAULT_WORKSPACE;
}

/**
 * The workspace `taskId`'s next attempt runs in (see
 * {@link resolveStatedWorkspace}): every task of a tree whose root runs in a
 * repo runs there too — filed children and adopted tasks alike — with no
 * write. Walks `folder_id` up (a recursive CTE, like tasks-core's
 * `nearestMandate`).
 */
export async function resolveTaskWorkspace(
  taskId: string,
  exec: DbExecutor = db,
): Promise<WorkspaceSpec> {
  return resolveStatedWorkspace(await statedWorkspaceChain(taskId, exec));
}

/**
 * {@link resolveTaskWorkspace} with the ancestor it is inherited from (`null`
 * when the task states it itself, or it is the default worktree) — what the
 * task detail shows.
 */
export async function resolveTaskWorkspaceSource(
  taskId: string,
  exec: DbExecutor = db,
): Promise<ResolvedTaskWorkspace> {
  const { spec, own, followed } = resolveStatedWorkspaceSource(
    await statedWorkspaceChain(taskId, exec),
  );
  const followedTask = followed?.taskId ?? null;
  return {
    spec,
    inheritedFrom: own ? null : followedTask,
    followedAncestor: followedTask,
  };
}

/** Every workspace stated up `taskId`'s folder chain, with its depth and task. */
async function statedWorkspaceChain(
  taskId: string,
  exec: DbExecutor,
): Promise<StatedWorkspace[]> {
  const ws = tasksWorkspace.table;
  const chain = await executeRows(exec, {
    label: "task resolved workspace",
    query: sql`WITH RECURSIVE chain(id, folder_id, depth) AS (
          SELECT t.id, t.folder_id, 0
            FROM ${_tasks} t
           WHERE t.id = ${taskId}
          UNION ALL
          SELECT p.id, p.folder_id, c.depth + 1
            FROM ${_tasks} p
            JOIN chain c ON p.id = c.folder_id
        )
        SELECT chain.depth AS depth, ${ws.spec} AS spec, chain.id AS "taskId"
          FROM chain
          JOIN ${ws} ON ${ws.taskId} = chain.id
         ORDER BY chain.depth`,
    row: z.object({
      depth: z.number(),
      spec: WorkspaceSpecSchema,
      taskId: z.string(),
    }),
  });
  return chain;
}

/**
 * Parses `spec` through its kind (a scratch profile's input schema fills in its
 * defaults), refusing one a task cannot launch in — an unknown profile, or one
 * whose input has no defaults — as a 400.
 */
export function parseTaskWorkspace(spec: WorkspaceSpec): WorkspaceSpec {
  try {
    return parseWorkspaceSpec(spec);
  } catch (err) {
    throw new HttpError(
      400,
      `Cannot launch a task in this workspace: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// Upsert the parsed spec; the worktree (the default) or `null` deletes the row.
export async function setTaskWorkspace(
  taskId: string,
  spec: WorkspaceSpec | null,
  exec: DbExecutor = db,
): Promise<void> {
  if (spec && spec.kind !== DEFAULT_WORKSPACE.kind) {
    await tasksWorkspace.upsert(
      taskId,
      { spec: parseTaskWorkspace(spec) },
      exec,
    );
  } else {
    await tasksWorkspace.delete(taskId, exec);
  }
}

/**
 * States `spec` as the task's own, the worktree included — what a person
 * picks in the task detail. Unlike {@link setTaskWorkspace} a worktree is
 * written as a row, not cleared: under an ancestor's repository, clearing
 * would inherit it again, so opting a subtask out takes a row of its own.
 */
export async function stateTaskWorkspace(
  taskId: string,
  spec: WorkspaceSpec,
  exec: DbExecutor = db,
): Promise<void> {
  await tasksWorkspace.upsert(taskId, { spec: parseTaskWorkspace(spec) }, exec);
}

/**
 * Carry where a task's work runs onto the task a hand-off continues it in:
 * the RESOLVED spec — a session under a repo tree keeps the repo even when
 * it came from an ancestor, a scratch run stays scratch. A worktree is
 * written as an explicit row only when the successor would otherwise inherit
 * a followed ancestor's (a repo above it); else no row, the default.
 */
export async function carryTaskWorkspace(
  fromTaskId: string,
  toTaskId: string,
  exec: DbExecutor = db,
): Promise<void> {
  // Every stated spec was parsed when it was written, so it is copied as
  // stored: a project removed since is refused where it is launched.
  const spec = await resolveTaskWorkspace(fromTaskId, exec);
  const { followed } = resolveStatedWorkspaceSource(
    await statedWorkspaceChain(toTaskId, exec),
  );
  const inheritsOther =
    followed !== null && followed.spec.kind !== DEFAULT_WORKSPACE.kind;
  if (spec.kind !== DEFAULT_WORKSPACE.kind || inheritsOther)
    await tasksWorkspace.upsert(toTaskId, { spec }, exec);
  else await tasksWorkspace.delete(toTaskId, exec);
}

// A subtask an agent files runs where the filing task's tree runs, when that
// is a workspace the tree follows (a repo): copied explicitly, so the child
// keeps it once re-filed to the root. A scratch task's child is not
// implicitly scratch (its kind does not `followsSubtasks`): nothing written.
export async function inheritTaskWorkspace(
  fromTaskId: string,
  toTaskId: string,
): Promise<void> {
  const resolved = await resolveTaskWorkspace(fromTaskId);
  if (WORKSPACE_KINDS[resolved.kind].followsSubtasks)
    await setTaskWorkspace(toTaskId, resolved);
}

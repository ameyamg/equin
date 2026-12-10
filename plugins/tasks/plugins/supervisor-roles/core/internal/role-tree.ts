import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import type { SupervisorRole } from "./roles";

// The role tree (`parentRoleId`), read over the WHOLE roles set (capped at
// SUPERVISOR_ROLES_MAX, read whole everywhere). A parent is set only when a
// role is created, to a role that exists, so the tree has no cycle; the walk
// still refuses one loudly rather than loop.

type TreeRole = Pick<SupervisorRole, "id" | "parentRoleId">;

/**
 * `roleId`'s ancestors, nearest first (its parent, then the parent's…),
 * itself excluded. An unknown `roleId` has none; a parent id naming no role
 * throws (the FK forbids it).
 */
export function roleAncestors<R extends TreeRole>(
  roleId: string,
  roles: readonly R[],
): R[] {
  const byId = new Map(roles.map((r) => [r.id as string, r]));
  const out: R[] = [];
  const seen = new Set<string>([roleId]);
  let parentId = byId.get(roleId)?.parentRoleId ?? null;
  while (parentId !== null) {
    if (seen.has(parentId))
      throw new Error(`Supervisor role tree has a cycle at "${parentId}".`);
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent)
      throw new Error(`Supervisor role parent "${parentId}" names no role.`);
    out.push(parent);
    parentId = parent.parentRoleId;
  }
  return out;
}

/** Whether `ancestorId` is a STRICT ancestor of `roleId` (never itself). */
export function isRoleAncestor(
  ancestorId: string,
  roleId: string,
  roles: readonly TreeRole[],
): boolean {
  return roleAncestors(roleId, roles).some((r) => r.id === ancestorId);
}

/**
 * Whether role `roleId` acts for `ownerId`'s work: it IS that role, or one of
 * its ancestors (a supervisor manages its sub-roles' work).
 */
export function roleActsFor(
  roleId: string,
  ownerId: string,
  roles: readonly TreeRole[],
): boolean {
  return roleId === ownerId || isRoleAncestor(roleId, ownerId, roles);
}

/**
 * Where role `roleId`'s work runs: its own `workspace`, else the nearest set
 * one up its parent chain, else `null` (the worktree).
 */
export function effectiveRoleWorkspace(
  roleId: string,
  roles: readonly Pick<SupervisorRole, "id" | "parentRoleId" | "workspace">[],
): WorkspaceSpec | null {
  const own = roles.find((r) => r.id === roleId);
  if (own?.workspace) return own.workspace;
  for (const r of roleAncestors(roleId, roles))
    if (r.workspace) return r.workspace;
  return null;
}

/**
 * The topmost role whose OWN `workspace` is one `matches` accepts — a
 * project's role (the role set to work in that project's repository, not a
 * sub-role inheriting it): the fewest ancestors wins, ties broken by id so
 * the answer never depends on the read's order. `null` when no role sets one.
 */
export function topmostRoleWithWorkspace<
  R extends Pick<SupervisorRole, "id" | "parentRoleId" | "workspace">,
>(
  roles: readonly R[],
  matches: (workspace: WorkspaceSpec) => boolean,
): R | null {
  let best: { role: R; depth: number } | null = null;
  for (const r of roles) {
    if (!r.workspace || !matches(r.workspace)) continue;
    const depth = roleAncestors(r.id, roles).length;
    if (
      best === null ||
      depth < best.depth ||
      (depth === best.depth && r.id < best.role.id)
    )
      best = { role: r, depth };
  }
  return best?.role ?? null;
}

/**
 * The project a workspace works on: a `repo` workspace's registered project,
 * else `null` — equin itself (a worktree, or a scratch dir run by equin).
 */
function projectOfWorkspace(spec: WorkspaceSpec | null): string | null {
  return spec?.kind === "repo" ? spec.project : null;
}

/**
 * Whether role `roleId` works on the same project as a conversation running
 * in `workspace`: its effective workspace ({@link effectiveRoleWorkspace})
 * names the same `repo` project, or neither is a `repo` (both are equin's).
 * An agent in another project's repository is listed only that project's
 * roles — equin's bug watchers and harness are not its business.
 */
export function roleSharesProject(
  roleId: string,
  workspace: WorkspaceSpec,
  roles: readonly Pick<SupervisorRole, "id" | "parentRoleId" | "workspace">[],
): boolean {
  return (
    projectOfWorkspace(effectiveRoleWorkspace(roleId, roles)) ===
    projectOfWorkspace(workspace)
  );
}

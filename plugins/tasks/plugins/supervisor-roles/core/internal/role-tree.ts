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

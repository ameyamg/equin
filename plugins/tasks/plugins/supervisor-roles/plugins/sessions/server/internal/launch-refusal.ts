import {
  isRoleAncestor,
  type SupervisorRole,
} from "@plugins/tasks/plugins/supervisor-roles/core";

/**
 * Why a role session may not open `targetRoleId`'s session, or `null` when it
 * may: only a STRICT descendant of its own role (a sub-role, at any depth) —
 * never its own (it is the live session), a sibling, or an ancestor.
 */
export function launchRoleRefusal(
  callerRoleId: string,
  targetRoleId: string,
  roles: readonly Pick<SupervisorRole, "id" | "parentRoleId">[],
): string | null {
  if (!roles.some((r) => r.id === targetRoleId))
    return `No supervisor role "${targetRoleId}".`;
  if (targetRoleId === callerRoleId)
    return "That is your own role: this session is its live one.";
  if (!isRoleAncestor(callerRoleId, targetRoleId, roles))
    return `${targetRoleId} is not a sub-role of your role: you launch sessions of your own sub-roles (and theirs) only.`;
  return null;
}

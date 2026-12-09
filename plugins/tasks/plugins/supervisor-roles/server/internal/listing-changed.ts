import type { SupervisorRole } from "../../core";

/** What the Supervisor roles section shows of a role (`renderSupervisorRoles`). */
type ListedFace = Pick<
  SupervisorRole,
  "listed" | "name" | "description" | "parentRoleId"
>;

/**
 * Whether a role's change (`null`: absent — before its create, after its
 * delete) changes what the Supervisor roles section lists: it enters or
 * leaves the list, or a listed role's name, description or parent (where it
 * nests) changes. A prompt, icon, section or workspace edit does not.
 */
export function listingChanged(
  before: ListedFace | null,
  after: ListedFace | null,
): boolean {
  const wasListed = before?.listed === true;
  const isListed = after?.listed === true;
  if (wasListed !== isListed) return true;
  if (!isListed || !before || !after) return false;
  return (
    before.name !== after.name ||
    before.parentRoleId !== after.parentRoleId ||
    before.description.trim() !== after.description.trim()
  );
}

import type { BackgroundSupervisor } from "../../core";

/** What the Background supervisors section shows of a role (`renderBackgroundSupervisors`). */
type ListedFace = Pick<BackgroundSupervisor, "listed" | "name" | "description">;

/**
 * Whether a role's change (`null`: absent — before its create, after its
 * delete) changes what the Background supervisors section lists: it enters or
 * leaves the list, or a listed role's name or description changes. A prompt, icon, section or workspace edit does not.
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
    before.description.trim() !== after.description.trim()
  );
}

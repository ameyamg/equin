import type { ListMembers, ListMembersOf } from "./types";

/** A row's members (`ListViewOptions.members`), typed by its read. */
export function listMembers<TRow, TMember>(
  members: ListMembers<TRow, TMember>,
): ListMembersOf<TRow> {
  // Erased: every part of it takes the members its read gives.
  return members as unknown as ListMembersOf<TRow>;
}

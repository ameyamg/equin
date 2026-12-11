/**
 * A song's tags once `deletedId` is gone: the parent takes its place (at the
 * same position, so a deleted first tag keeps the genre), dropped when the
 * deleted tag was a root or the song already holds the parent.
 */
export function replaceDeletedTag(
  tags: readonly string[],
  deletedId: string,
  parentId: string | null,
): string[] {
  const out: string[] = [];
  for (const tag of tags) {
    const next = tag === deletedId ? parentId : tag;
    if (next !== null && !out.includes(next)) out.push(next);
  }
  return out;
}

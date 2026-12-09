import type {
  DataViewRowEntry,
  DataViewSection,
} from "@plugins/primitives/plugins/data-view/web";

type Section = DataViewSection<unknown>;

/**
 * An OPEN fold row as it was last drawn: its entry, its section and the
 * entries drawn just before it there (nearest first, at most
 * {@link HOLD_NEIGHBOURS}).
 *
 * A fold row sits at its value's first row in the read (`foldByValue`), so
 * when that row leaves — the newest mail of a bundle marked done — the row
 * moves down to the next member's place, under the reader's pointer, while
 * the user is working through the open bundle. Held, it stays where it was
 * until it is closed; then it takes its place in the read again.
 *
 * A headed fold's open row stands for its value's own read, not for the
 * head row the list's read holds: while that read still has members, a
 * moment where the list's read has no row of the value (the head marked
 * done is drawn gone at once, the next head comes with the server's answer)
 * draws the held entry in its place (`standIn`) instead of dropping the row.
 */
export interface FoldHold {
  /** The fold row's entry as last drawn (its key is `foldGroupKey`). */
  entry: DataViewRowEntry<unknown>;
  section: string | null;
  /** The keys of the entries drawn before it in its section, nearest first. */
  after: readonly string[];
}

/** How many entries before a held fold row anchor it: past them all gone at
 *  once, it goes to its section's head. */
const HOLD_NEIGHBOURS = 16;

/** Where `entryKey` is drawn in `sections` now, or null when it is not. */
export function foldHoldOf(
  sections: readonly Section[],
  entryKey: string,
): FoldHold | null {
  for (const section of sections) {
    const i = section.entries.findIndex((e) => e.key === entryKey);
    if (i === -1) continue;
    const after: string[] = [];
    for (let j = i - 1; j >= 0 && after.length < HOLD_NEIGHBOURS; j--) {
      after.push(section.entries[j]!.key);
    }
    return { entry: section.entries[i]!, section: section.key, after };
  }
  return null;
}

export function sameFoldHold(a: FoldHold | null, b: FoldHold | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.entry === b.entry &&
    a.section === b.section &&
    a.after.length === b.after.length &&
    a.after.every((k, i) => b.after[i] === k)
  );
}

/**
 * `sections` with the held fold row drawn where `hold` says: in its section,
 * right after the nearest entry of `hold.after` still drawn there (none: at
 * the section's head). Both sections' counts follow a move across them, and a
 * section the row leaves empty is dropped as `foldByValue` drops one (unless
 * it pages its own read or heads nested sections).
 *
 * With `standIn`, a row the read does not draw at all is drawn from
 * `hold.entry` (the section gaining it counts one more).
 *
 * Returns `sections` itself when nothing moves: the row is not drawn (the
 * group left) and no stand-in is asked, it is already in place, or its
 * section is not drawn any more — a hold is a drawing, never a reason to
 * mint a section.
 */
export function holdFoldPlace(
  sections: Section[],
  hold: FoldHold,
  { standIn }: { standIn: boolean },
): Section[] {
  const key = hold.entry.key;
  const from = sections.findIndex((s) => s.entries.some((e) => e.key === key));
  const to = sections.findIndex((s) => s.key === hold.section);
  if (to === -1 || (from === -1 && !standIn)) return sections;
  const entry =
    from === -1
      ? hold.entry
      : sections[from]!.entries.find((e) => e.key === key)!;
  const rest = sections[to]!.entries.filter((e) => e.key !== key);
  const index = new Map(rest.map((e, i) => [e.key, i]));
  const anchor = hold.after.find((k) => index.has(k));
  const at = anchor === undefined ? 0 : index.get(anchor)! + 1;
  if (from === to && sections[to]!.entries[at] === entry) return sections;
  const placed: DataViewRowEntry<unknown>[] = [
    ...rest.slice(0, at),
    entry,
    ...rest.slice(at),
  ];
  const parents = new Set(
    sections.flatMap((s) =>
      s.nesting?.parentKey == null ? [] : [s.nesting.parentKey],
    ),
  );
  const out: Section[] = [];
  sections.forEach((section, i) => {
    if (i === to) {
      out.push({
        ...section,
        entries: placed,
        count:
          from === to
            ? section.count
            : { ...section.count, n: section.count.n + 1 },
      });
      return;
    }
    if (i === from) {
      const entries = section.entries.filter((e) => e.key !== key);
      if (
        entries.length === 0 &&
        section.paging === undefined &&
        (section.key === null || !parents.has(section.key))
      ) {
        return;
      }
      out.push({
        ...section,
        entries,
        count: { ...section.count, n: Math.max(0, section.count.n - 1) },
      });
      return;
    }
    out.push(section);
  });
  return out;
}

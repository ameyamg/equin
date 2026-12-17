export type Side = "show" | "recall";
export interface Direction {
  readonly show: readonly string[];
  readonly recall: readonly string[];
}

/** What pressing a face's chip on a side does: the direction it makes, or why it makes none. */
export type FacePress =
  | { readonly kind: "direction"; readonly direction: Direction }
  | { readonly kind: "refused"; readonly why: string };

const SIDE_LABEL: Record<Side, string> = { show: "Show", recall: "Recall" };

/**
 * The faces a deck's cards show and the faces recalled: picking a face on
 * one side takes it off the other (a face is shown or recalled, never both).
 * Picking the other side's only face swaps the two sides (so a two-face deck
 * can still flip its direction), and a side's last face stays on — pressing
 * it is refused, saying which side.
 */
export function pressFace(
  current: Direction,
  side: Side,
  face: string,
): FacePress {
  const other: Side = side === "show" ? "recall" : "show";
  const mine = current[side];
  if (mine.includes(face)) {
    if (mine.length === 1)
      return {
        kind: "refused",
        why: `${SIDE_LABEL[side]} needs at least one face`,
      };
    return {
      kind: "direction",
      direction: { ...current, [side]: mine.filter((f) => f !== face) },
    };
  }
  const theirs = current[other].filter((f) => f !== face);
  if (theirs.length === 0)
    return {
      kind: "direction",
      direction: { show: current.recall, recall: current.show },
    };
  const added = [...mine, face];
  return {
    kind: "direction",
    direction:
      side === "show"
        ? { show: added, recall: theirs }
        : { show: theirs, recall: added },
  };
}

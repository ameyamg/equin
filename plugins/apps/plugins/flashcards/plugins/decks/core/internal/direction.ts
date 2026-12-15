/**
 * A direction: which faces a card shows and which the user recalls
 * (Toki Pona: sitelen pona + word → English). Memory is tracked per
 * direction, keyed by its one spelling: the sorted shown faces, `>`, the
 * sorted recalled faces, each set joined by `,` (`sitelen-pona,word>english`).
 */
export type DirectionKey = string & { readonly __direction: unique symbol };

export interface Direction {
  readonly show: readonly string[];
  readonly recall: readonly string[];
}

const FACE_ID = /^[^,>\s]+$/;

/** The one spelling of a direction. Throws on an empty side, a face on both sides, or a face id that cannot be spelled. */
export function directionKey(direction: Direction): DirectionKey {
  const problem = directionProblem(direction);
  if (problem !== null) throw new Error(`flashcards direction: ${problem}`);
  const side = (faces: readonly string[]) =>
    [...new Set(faces)].sort().join(",");
  return `${side(direction.show)}>${side(direction.recall)}` as DirectionKey;
}

/**
 * The faces a revealed card draws small under its answer, besides the one it
 * showed and the one it asked: the user's pick, or — none made yet — every
 * face of the direction. A face outside it (Toki Pona's sitelen sitelen)
 * appears only once picked.
 */
export function answerFacesOf(deck: {
  readonly showFaces: readonly string[];
  readonly recallFaces: readonly string[];
  readonly answerFaces: readonly string[] | null;
}): ReadonlySet<string> {
  return new Set(deck.answerFaces ?? [...deck.showFaces, ...deck.recallFaces]);
}

/** Why a direction is not one, or null when it is. */
export function directionProblem(direction: Direction): string | null {
  if (direction.show.length === 0) return "it shows no face";
  if (direction.recall.length === 0) return "it recalls no face";
  for (const f of [...direction.show, ...direction.recall])
    if (!FACE_ID.test(f)) return `face id "${f}" holds a comma, a > or a space`;
  const shown = new Set(direction.show);
  const both = direction.recall.filter((f) => shown.has(f));
  if (both.length > 0)
    return `face ${both.join(", ")} is both shown and recalled`;
  return null;
}

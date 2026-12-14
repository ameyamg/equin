import type { ReactElement, ReactNode } from "react";
import type { DeckField } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { ToggleChip } from "@plugins/primitives/plugins/css/plugins/toggle-chip/web";
import "./face-picker.css";

type Side = "show" | "recall";
interface Direction {
  readonly show: readonly string[];
  readonly recall: readonly string[];
}

/** What pressing a face's chip on a side does: the direction it makes, or why it makes none. */
export type FacePress =
  | { readonly kind: "direction"; readonly direction: Direction }
  | { readonly kind: "refused"; readonly why: string };

const SIDE_LABEL: Record<Side, string> = { show: "Show", recall: "Recall" };
const needsAFace = (side: Side): FacePress => ({
  kind: "refused",
  why: `${SIDE_LABEL[side]} needs at least one face`,
});

/**
 * The faces a deck's cards show and the faces recalled (the prototype's
 * `.pair`): a row of chips per side, any number on each. Picking a face on
 * one side takes it off the other (a face is shown or recalled, never both),
 * and a side's last face stays on — a press that would leave a side empty is
 * refused, saying which side.
 */
export function pressFace(
  current: Direction,
  side: Side,
  face: string,
): FacePress {
  const other: Side = side === "show" ? "recall" : "show";
  const mine = current[side];
  if (mine.includes(face)) {
    if (mine.length === 1) return needsAFace(side);
    return {
      kind: "direction",
      direction: { ...current, [side]: mine.filter((f) => f !== face) },
    };
  }
  const theirs = current[other].filter((f) => f !== face);
  if (theirs.length === 0) return needsAFace(other);
  const added = [...mine, face];
  return {
    kind: "direction",
    direction:
      side === "show"
        ? { show: added, recall: theirs }
        : { show: theirs, recall: added },
  };
}

const SIDES: readonly { side: Side; label: string }[] = [
  { side: "show", label: "Show" },
  { side: "recall", label: "Recall" },
];

export function FacePicker({
  faces,
  chipOf,
  show,
  recall,
  onChange,
}: {
  faces: readonly DeckField[];
  /** What a face's chip shows. */
  chipOf: (face: DeckField) => ReactNode;
  show: readonly string[];
  recall: readonly string[];
  onChange: (next: Direction) => void;
}): ReactElement {
  const current = { show, recall };
  return (
    <div className="fc-faces">
      {SIDES.map(({ side, label }) => (
        <FaceRow key={side} label={label}>
          {faces.map((f) => {
            const press = pressFace(current, side, f.id);
            return (
              <ToggleChip
                key={f.id}
                variant="outline"
                active={current[side].includes(f.id)}
                disabled={press.kind === "refused"}
                tooltip={
                  press.kind === "refused"
                    ? `${f.label}: ${press.why}`
                    : f.label
                }
                aria-label={`${label} ${f.label}`}
                onClick={() => {
                  if (press.kind === "direction") onChange(press.direction);
                }}
              >
                {chipOf(f)}
              </ToggleChip>
            );
          })}
        </FaceRow>
      ))}
    </div>
  );
}

function FaceRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement {
  return (
    <>
      <span className="fc-faces-label">{label}</span>
      <div className="fc-faces-chips">{children}</div>
    </>
  );
}

import type { ComponentType, ReactElement, ReactNode } from "react";
import type { CardFace } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { ToggleChip } from "@plugins/primitives/plugins/css/plugins/toggle-chip/web";
import "./face-picker.css";

type Side = "show" | "recall";
interface Direction {
  readonly show: readonly string[];
  readonly recall: readonly string[];
}

/**
 * The faces a deck's cards show and the faces recalled (the prototype's
 * `.pair`): a row of chips per side, any number on each. Picking a face on
 * one side takes it off the other (a face is shown or recalled, never both),
 * and a side's last face stays on — so every press makes a direction.
 */
export function nextDirection(
  current: Direction,
  side: Side,
  face: string,
): Direction | null {
  const other: Side = side === "show" ? "recall" : "show";
  const mine = current[side];
  if (mine.includes(face)) {
    if (mine.length === 1) return null;
    return { ...current, [side]: mine.filter((f) => f !== face) };
  }
  const theirs = current[other].filter((f) => f !== face);
  if (theirs.length === 0) return null;
  const added = [...mine, face];
  return side === "show"
    ? { show: added, recall: theirs }
    : { show: theirs, recall: added };
}

const SIDES: readonly { side: Side; label: string }[] = [
  { side: "show", label: "Show" },
  { side: "recall", label: "Recall" },
];

export function FacePicker({
  faces,
  Chip,
  show,
  recall,
  onChange,
}: {
  faces: readonly CardFace[];
  Chip: ComponentType<{ face: string }>;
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
            const next = nextDirection(current, side, f.id);
            return (
              <ToggleChip
                key={f.id}
                variant="outline"
                active={current[side].includes(f.id)}
                tooltip={f.label}
                aria-label={`${label} ${f.label}`}
                onClick={() => {
                  if (next !== null) onChange(next);
                }}
              >
                <Chip face={f.id} />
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

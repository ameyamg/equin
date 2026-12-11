import { useState, type ReactElement } from "react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import "./number-stepper.css";

export interface NumberStepperProps {
  value: number;
  /** Lowest value it hands out (a whole number). */
  min: number;
  /** Highest value it hands out (a whole number). */
  max: number;
  /** What − and + move by. */
  step: number;
  /** The accessible name of the number ("Cards per round"). */
  label: string;
  /** A new value: a whole number in [min, max], never the one it holds. */
  onChange: (next: number) => void;
  className?: string;
}

/** `v` as a whole number in [min, max]. */
export function clampStep(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(v)));
}

/**
 * A number the user moves by a step or types (a round's size): − / the
 * number / +, in one sunk track (`data-slot="number-stepper"`). The field
 * keeps what is typed while it is not a number yet (empty, "-"), and hands
 * out a value only once it is one — clamped to the range.
 */
export function NumberStepper({
  value,
  min,
  max,
  step,
  label,
  onChange,
  className,
}: NumberStepperProps): ReactElement {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min > max)
    throw new Error(
      `NumberStepper: [${min}, ${max}] is not a range of whole numbers`,
    );
  // What the field shows while typed text is not the value (yet).
  const [typed, setTyped] = useState<string | null>(null);
  const set = (next: number) => {
    const v = clampStep(next, min, max);
    if (v !== value) onChange(v);
  };
  return (
    <span
      data-slot="number-stepper"
      className={cn("number-stepper", className)}
    >
      <button
        type="button"
        aria-label="Fewer"
        disabled={value <= min}
        onClick={() => {
          setTyped(null);
          set(value - step);
        }}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        aria-label={label}
        value={typed ?? String(value)}
        onChange={(e) => {
          const text = e.target.value;
          const n = Number(text);
          if (text.trim() === "" || !Number.isFinite(n)) {
            setTyped(text);
            return;
          }
          setTyped(clampStep(n, min, max) === n ? null : text);
          set(n);
        }}
        onBlur={() => setTyped(null)}
      />
      <button
        type="button"
        aria-label="More"
        disabled={value >= max}
        onClick={() => {
          setTyped(null);
          set(value + step);
        }}
      >
        +
      </button>
    </span>
  );
}

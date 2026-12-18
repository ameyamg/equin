import type { ComponentPropsWithoutRef, ReactNode } from "react";
import {
  cn,
  controlsGapClassFor,
  useControlSize,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { yieldClass } from "@plugins/primitives/plugins/css/plugins/yield/web";

/**
 * What the box's edge says:
 * - `rest` — the field at rest (`input`), its focus ring shown on focus within;
 * - `drop` — a file is dragged over it (`primary`);
 * - `active` — something is live in it (a voice talking: the accent, faint);
 * - `user` — the person is the one live in it (their words being heard: the
 *   text colour, faint);
 * - `attention` — what it holds needs a look (a reply it could not read aloud).
 */
export type ComposerBoxEdge = "rest" | "drop" | "active" | "user" | "attention";

const EDGE: Record<ComposerBoxEdge, string> = {
  rest: "border-input",
  drop: "border-primary",
  active: "border-primary/40",
  user: "border-foreground/30",
  attention: "border-warning/45",
};

/**
 * The prompt box: the card a composer's text and its action row sit in — the
 * shape group's card corners, the density group's `padComposer` and the
 * palette's `composer` fill. The text editor draws its field in it, and a
 * surface that stands in the prompt's place (voice mode) draws in the same
 * box, so the two cannot differ but by what they hold.
 */
export function ComposerBox({
  edge = "rest",
  disabled = false,
  className,
  ...rest
}: ComponentPropsWithoutRef<"div"> & {
  edge?: ComposerBoxEdge;
  disabled?: boolean;
}) {
  return (
    <div
      {...rest}
      // Yields, never grows: the self-contained box falls below its content
      // width inside an arbitrary external flex parent.
      className={cn(
        yieldClass("x"),
        "focus-border-within w-full rounded-card border p-composer transition-colors",
        EDGE[edge],
        disabled ? "bg-input/50 dark:bg-input/80" : "bg-composer",
        className,
      )}
    />
  );
}

/**
 * A line of the box's own text, at the editable's inset (`padComposerText`)
 * and its type role (`text-body`) — what a surface standing in the prompt's
 * place writes where the field's text would be. Single-line: its `<Text>`
 * leaves ellipsize.
 */
export function ComposerLine({ children }: { children: ReactNode }) {
  return <Line className="gap-smd p-composer-text text-body">{children}</Line>;
}

/**
 * `ComposerLine`'s wrapping twin, for words that run long (a reply being
 * said, the person's words being heard): its `lead` (a mark, a label) stays
 * on the first line, centred on it (`h-lh`), and the text beside it wraps
 * over as many lines as it takes instead of ellipsizing after the first.
 */
export function ComposerText({
  lead,
  children,
}: {
  lead: ReactNode;
  children: ReactNode;
}) {
  return (
    <Stack
      direction="row"
      gap="smd"
      align="start"
      className="p-composer-text text-body"
    >
      <Line className={cn("h-lh gap-smd", rigidClass())}>{lead}</Line>
      <Fill>
        {/* A flow region whatever surrounds the box: its leaves wrap. */}
        <Stack gap="none">{children}</Stack>
      </Fill>
    </Stack>
  );
}

/**
 * The box's action row, at the inset the prompt editor's own row reads
 * (`padComposerActions`) and the ambient density's touch gap.
 */
export function ComposerActions({ children }: { children: ReactNode }) {
  const controlSize = useControlSize();
  return (
    <Stack
      direction="row"
      align="center"
      gap="xs"
      className={cn("p-composer-actions", controlsGapClassFor(controlSize))}
    >
      {children}
    </Stack>
  );
}

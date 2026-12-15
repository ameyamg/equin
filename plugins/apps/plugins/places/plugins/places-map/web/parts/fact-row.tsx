import type { ReactNode } from "react";
import type { CollapsibleTriggerBag } from "@plugins/primitives/plugins/collapsible/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";

// Local part `FactRow` (surface parts, kind "local-part").
//
// What it is: a fact of a place card, a ruled row led by an icon, as tall as
// a control, holding rich content (two lines, a link) and an action at its
// end; one of them folds out a body under its text. Content of the app's
// own: the surface parts hold no content parts.

/** One ruled fact row: its cells in a line (an icon, the fact, an action). */
export function FactRow({ children }: { children: ReactNode }): ReactNode {
  return (
    <Stack
      direction="row"
      align="center"
      gap="md"
      // eslint-disable-next-line rail/no-adhoc-band -- No flaw: this IS the local part that owns the strip (FactRow); its rule spans the card's text column on purpose, which a Band (rule on the region's edge) does not draw
      className="min-h-10 border-t py-xs first:border-t-0"
    >
      {children}
    </Stack>
  );
}

/** A ruled fact row that is a button: it folds `FactRowDetail` out under it. */
export function FactRowButton({
  trigger,
  children,
}: {
  /** The fold's trigger bag (`useCollapsible`'s `triggerControlProps`, or a
   *  `<Collapsible>`'s): its state, the body it folds and its toggle. */
  trigger: CollapsibleTriggerBag;
  children: ReactNode;
}): ReactNode {
  return (
    <Line
      as="button"
      type="button"
      {...trigger}
      // eslint-disable-next-line rail/no-adhoc-band -- No flaw: this IS the local part that owns the strip (FactRow); its rule spans the card's text column on purpose, which a Band (rule on the region's edge) does not draw
      className="min-h-10 w-full gap-md border-t py-xs text-left first:border-t-0"
    >
      {children}
    </Line>
  );
}

/** What a fact row folds out: lines under the row's text, past its icon. */
export function FactRowDetail({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return (
    <Stack gap="2xs" className="pb-xs pl-xl">
      {children}
    </Stack>
  );
}

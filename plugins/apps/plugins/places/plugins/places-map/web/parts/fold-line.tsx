import type { ReactNode } from "react";
import {
  CollapsibleTrigger,
  type CollapsibleTriggerBag,
} from "@plugins/primitives/plugins/collapsible/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";

// Local part `FoldLine` (surface parts, kind "local-part").
//
// What it is: the button of a fold drawn as one rounded line lit on hover,
// outside any list of rows — the sidebar's title (which folds the whole
// sidebar) and an earlier answer's summary in the Ask thread (bordered, its
// chevron leading and "Show" trailing). Content of the app's own: the
// surface parts hold no content parts.

/** The sidebar's title line: it folds the sidebar (inside a `CollapsibleProvider`). */
export function FoldTitleLine({
  label,
  children,
}: {
  /** Its accessible name. */
  label: string;
  children: ReactNode;
}): ReactNode {
  return (
    <CollapsibleTrigger
      aria-label={label}
      className="gap-sm rounded-md p-xs hover:bg-hover-fill"
    >
      {children}
    </CollapsibleTrigger>
  );
}

/** A bordered summary line that unfolds what it sums up: the trigger of a
 *  `useCollapsible` whose content is a `FoldMotion` below it. */
export function FoldSummaryLine({
  trigger,
  children,
}: {
  /** The collapsible's trigger bag (`triggerControlProps`). */
  trigger: CollapsibleTriggerBag;
  children: ReactNode;
}): ReactNode {
  return (
    <Line
      as="button"
      type="button"
      {...trigger}
      className="w-full gap-xs rounded-md border px-sm py-xs text-left text-muted-foreground hover:bg-hover-fill"
    >
      {children}
    </Line>
  );
}

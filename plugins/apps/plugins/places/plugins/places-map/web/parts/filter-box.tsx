import type { DragEvent, ReactNode } from "react";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Surface } from "@plugins/primitives/plugins/css/plugins/surface/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";

// Local part `FilterBox` (surface parts, kind "local-part").
//
// Why no shared part fits: the tag filter is a sunken box of chip rows in
// which a group of chips is itself a tinted box that is a drop target, with
// a dashed pill to drop a chip on for a row of its own, and the preset's
// actions under a rule that spans the box's text column. `Part.Card` is a
// bordered card on the card pad with full-width bars; no part is a chip
// group or a drop zone. A washed `Part.Card` (`wash="accent"`) is a tinted
// box, but a chip group is no card: it takes drag handlers and sits on a
// chip's distances, not the card's inset.

/** What a drop zone needs from its owner: the handlers of the drag over it. */
export interface DropZoneProps {
  onDragOver: (e: DragEvent<HTMLElement>) => void;
  onDragLeave: (e: DragEvent<HTMLElement>) => void;
  onDrop: (e: DragEvent<HTMLElement>) => void;
}

/** The sunken box: its lines stacked, then `footer` under a rule. */
export function FilterBox({
  footer,
  children,
}: {
  footer?: ReactNode;
  children: ReactNode;
}): ReactNode {
  return (
    <Surface level="sunken" className="rounded-lg p-sm">
      <Stack gap="xs">
        {children}
        {footer === undefined ? null : (
          <Cluster gap="2xs" className="border-t pt-xs">
            {footer}
          </Cluster>
        )}
      </Stack>
    </Surface>
  );
}

/**
 * The chips of one row, a drop target: tinted as one group when it holds
 * several (`grouped`), lit while a chip is dragged over it (`over`).
 */
export function FilterChipGroup({
  grouped,
  over,
  zone,
  children,
}: {
  grouped: boolean;
  over: boolean;
  zone: DropZoneProps;
  children: ReactNode;
}): ReactNode {
  return (
    <Cluster
      gap="2xs"
      {...zone}
      className={cn(
        "rounded-lg border border-transparent p-2xs",
        grouped && "border-primary/20 bg-primary/5",
        over && "border-primary bg-primary/10",
      )}
    >
      {children}
    </Cluster>
  );
}

/** The dashed pill a dragged chip is dropped on, for a row of its own. */
export function FilterDropPill({
  over,
  zone,
  children,
}: {
  over: boolean;
  zone: DropZoneProps;
  children: ReactNode;
}): ReactNode {
  return (
    <Cluster
      {...zone}
      className={cn(
        "rounded-full border border-dashed border-border px-sm py-2xs",
        over && "border-primary bg-primary/10",
      )}
    >
      {children}
    </Cluster>
  );
}

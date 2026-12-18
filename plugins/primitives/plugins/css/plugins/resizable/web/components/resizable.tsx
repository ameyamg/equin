import * as ResizablePrimitive from "react-resizable-panels";
import { useParentGroup } from "react-resizable-panels";

import {
  cn,
  Separator,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Halo } from "@plugins/primitives/plugins/css/plugins/halo/web";
import { Pin } from "@plugins/primitives/plugins/css/plugins/pin/web";

function ResizablePanelGroup({
  className,
  ...props
}: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn(
        "flex h-full w-full aria-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

function ResizablePanel({ ...props }: ResizablePrimitive.PanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />;
}

/**
 * The separator between two panels: a 1px line, focusable, with a 4px hit
 * band (`::after`). Its keyboard-focus ring is a halo on the line's two long
 * sides, in room the separator owns — the separator is the line plus 1px each
 * side (3px), so a panel next to it cannot cover the ring. The separator is
 * the library's own element (a flex item of the group), so the halo is inside
 * it and its focus reaches the ring through `group/separator`.
 */
function ResizableHandle({
  withHandle,
  className,
  ...props
}: ResizablePrimitive.SeparatorProps & {
  withHandle?: boolean;
}) {
  const group = useParentGroup();
  if (group === null)
    throw new Error("ResizableHandle must be inside a ResizablePanelGroup");
  // A horizontal group lays its panels side by side: the line between them
  // is vertical.
  const vertical = group.orientation === "horizontal";
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      className={cn(
        "group/separator relative flex items-stretch justify-center outline-hidden after:absolute",
        vertical
          ? "after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2"
          : "flex-col after:inset-x-0 after:top-1/2 after:h-1 after:-translate-y-1/2",
        className,
      )}
      {...props}
    >
      <Halo
        spread={1}
        shape={vertical ? "vertical-line" : "horizontal-line"}
        ringClassName={cn(
          "outline-transparent group-focus-visible/separator:outline-ring",
        )}
      >
        {/* The library's element is the focusable separator; this is only
            its line. */}
        <Separator
          aria-hidden
          orientation={vertical ? "vertical" : "horizontal"}
        />
      </Halo>
      {withHandle && (
        <Pin to="center" layer="raised">
          <div
            className={cn(
              "h-6 w-1 rounded-lg bg-border",
              !vertical && "rotate-90",
            )}
          />
        </Pin>
      )}
    </ResizablePrimitive.Separator>
  );
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };

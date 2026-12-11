import type { ReactNode } from "react";
import { z } from "zod";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  Stack,
  insetClass,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  CollapsibleChevron,
  CollapsibleContent,
  CollapsibleProvider,
  CollapsibleTrigger,
} from "@plugins/primitives/plugins/collapsible/web";
import {
  hoverRevealGroup,
  hoverRevealTargetWithGroupFocus,
} from "@plugins/primitives/plugins/hover-reveal/web";
import { useDraft } from "@plugins/primitives/plugins/kept-state/web";
import { defineStore } from "@plugins/primitives/plugins/dom/plugins/web-storage/web";

/**
 * Which sections the user folded, by label. A companion's window opens fresh
 * each time (a Chrome popup, the menu-bar tray), so the choice is kept on the
 * device rather than as view state of a place that dies with the window. Each
 * companion is its own browser (Chrome, the native helper's web view), so a
 * label is unique enough: two companions never share this storage.
 */
const collapsedSections = defineStore({
  owner: "companions.panel.collapsed",
  label: "Companion folded sections",
  area: "local",
  cap: "4 KB",
  ttl: Infinity,
  whenFull: "refuse",
  schema: z.boolean(),
});

/**
 * One labelled block of a companion's panel: a caption-sized title ("Apps",
 * "Wish", "equin.ai") on the rows' rail, then its body. Every section with a
 * title draws it through this, so titles look the same in every section and
 * every companion (the prototypes' `.sect`: small, semibold, muted).
 *
 * The title folds the section: a click on it hides the body (the chevron
 * beside it shows on hover, and stays while folded), and the choice is kept
 * across openings of the panel.
 */
export function PanelSection({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useDraft(collapsedSections, false, {
    scope: label,
  });
  return (
    <CollapsibleProvider
      open={!collapsed}
      onOpenChange={(open) => setCollapsed(!open)}
    >
      <Stack gap="none">
        <CollapsibleTrigger
          className={cn(
            hoverRevealGroup,
            "rounded-sm",
            insetClass({ x: "lg", t: "md", b: "2xs" }),
          )}
        >
          <Stack direction="row" gap="2xs" align="center">
            <Text
              as="span"
              variant="caption"
              tone="muted"
              className="font-semibold"
            >
              {label}
            </Text>
            <Text as="span" variant="caption" tone="muted">
              <CollapsibleChevron
                // Shown on the title's hover or keyboard focus while open,
                // and always while folded (so a folded section says so).
                className={cn(
                  "size-3",
                  !collapsed && hoverRevealTargetWithGroupFocus,
                )}
              />
            </Text>
          </Stack>
        </CollapsibleTrigger>
        <CollapsibleContent>{children}</CollapsibleContent>
      </Stack>
    </CollapsibleProvider>
  );
}

import { Icon } from "@plugins/ui/plugins/icons/web";
import type { IconRef } from "@plugins/ui/plugins/icons/core";
import {
  SidebarRailRule,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  cn,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { type ComponentType, type ReactNode } from "react";
import {
  rolePickClass,
  rolePickScope,
} from "@plugins/primitives/plugins/css/plugins/text/web";
import { LiveNavCount } from "@plugins/primitives/plugins/app-shell/plugins/nav-count/web";
import type { Counts } from "@plugins/primitives/plugins/app-shell/plugins/nav-count/core";
import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";
import { SIDEBAR_HEADING_PICKS } from "@plugins/ui/plugins/tokens/plugins/sidebar-metrics/core";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import {
  useCollapsible,
  CollapsibleChevron,
  FoldMotion,
} from "@plugins/primitives/plugins/collapsible/web";

/**
 * A collapsible sidebar section: its heading (icon, title, its count — as
 * data, `count`, drawn by nav-count in the theme's count look — an
 * optional extra such as a "+", the fold chevron) over its rows. In the icon rail (`rail:`)
 * the heading is a hairline — the rail lists places to go, its rows draw
 * their glyph alone, and the heading's words, "+" and fold are the peek's.
 * The fold is the same in both forms: a section folded in the full sidebar
 * is its hairline alone in the rail.
 */
export function SidebarPaneSection({
  icon,
  title,
  count,
  labelExtra: LabelExtra,
  defaultOpen = true,
  children,
}: {
  icon: IconRef;
  title: string;
  /** The section's count ("Tags 9"), as a read: drawn after the title. */
  count?: ResourceResult<Counts>;
  /** An action beside the title (a "+"), never a count: that is `count`. */
  labelExtra?: ComponentType;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const { open, triggerControlProps, contentProps } = useCollapsible({
    defaultOpen,
    // A sidebar's sections have distinct titles: the title names the fold.
    keep: `sidebar-section:${title}`,
  });
  return (
    // In the icon rail the sections stack at their content's height (a
    // glyph column, under one another) rather than sharing the height.
    // eslint-disable-next-line layout/no-adhoc-layout -- shadcn SidebarGroup is the flex-column clip container for a collapsible section; flex/min-h-0/overflow-hidden configure the third-party component's own box, not a primitive boundary
    <SidebarGroup className="flex min-h-0 flex-1 flex-col overflow-hidden rail:flex-none">
      {/* In the icon rail the heading is a hairline (its words, "+" and
          fold are the peek's). */}
      <SidebarRailRule />
      {/* The heading's type is the theme's pick (sidebar-metrics
          `sidebarHeading…`; unset, the `label` rung SidebarGroupLabel
          draws). Its scope sits on a box-less parent: the style-query
          fallback (engines without CSS `if()`) reads the parent's vars. */}
      <span
        className="contents"
        style={rolePickScope(SIDEBAR_HEADING_PICKS.section)}
      >
        <SidebarGroupLabel
          className={cn(
            rolePickClass(SIDEBAR_HEADING_PICKS.section.fallback),
            // The label row stays rigid inside SidebarGroup's flex column.
            rigidClass(),
            "group/label cursor-pointer gap-sm select-none hover:text-sidebar-foreground",
          )}
          {...triggerControlProps}
        >
          <Icon icon={icon} className="size-4" />
          {title}
          {count && <LiveNavCount read={count} />}
          {LabelExtra && <LabelExtra />}
          <CollapsibleChevron open={open} className="ml-auto size-4" />
        </SidebarGroupLabel>
      </span>
      <FoldMotion
        {...contentProps}
        // eslint-disable-next-line layout/no-adhoc-layout -- the fold box is the section's flexible cell in SidebarGroup's flex column (the fold caps its height, so its siblings take the room back as it closes); the body inside fills it
        className="flex min-h-0 flex-1 flex-col"
      >
        <SidebarGroupContent
          // eslint-disable-next-line layout/no-adhoc-layout -- shadcn SidebarGroupContent is the flexible scrolling body of the section; flex/min-h-0/overflow-hidden configure the third-party component's own box
          className="min-h-0 flex flex-1 flex-col overflow-hidden"
        >
          {children}
        </SidebarGroupContent>
      </FoldMotion>
    </SidebarGroup>
  );
}

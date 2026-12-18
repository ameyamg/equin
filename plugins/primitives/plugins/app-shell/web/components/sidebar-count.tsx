import type { ReactElement } from "react";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { SIDEBAR_COUNT_PICK } from "@plugins/ui/plugins/tokens/plugins/sidebar-metrics/core";

/**
 * A nav row's count — the number a row's `trail` draws ("Inbox 12"). The
 * theme owns its look, so every sidebar count in every app follows one set of
 * tokens: its type is sidebar-metrics' `sidebarCount…` pick (rung, weight,
 * family), its box `sidebarCountHeight` / `sidebarCountPad`, its colours
 * sidebar-palette's `sidebarCount` (fill) / `sidebarCountForeground`. Unset,
 * it draws what `<Text variant="count" tone="faint">` draws: the bare number
 * in faint compact type. A theme with count pills sets a fill and a box.
 *
 * `step="base"`: the pick draws the rung it names in a compact region too, as
 * the `count` treatment never steps down.
 *
 * Compensates for: a nav entry's `trail` takes any component, so a count can
 * still be hand-drawn there (`<Text variant="count">`) out of the theme's
 * reach; a `count` data field the row draws itself is the redesign
 * (follow-up task filed with this change).
 *
 * Tabular figures, so counts down the sidebar align; a pill is always round
 * (with no fill — the default — its corners draw nothing).
 *
 * `content-center`: a pill shorter than its rung's line (an 11px number on
 * the `2xs` rung's 16px line, in a 15px box padded 1px) overflows its grid
 * track, which would start at the box's top and draw the number 1.5px low;
 * centring the track keeps the number on the pill's middle.
 */
export function SidebarCount({ count }: { count: number }): ReactElement {
  return (
    <Center
      as="span"
      className="h-sidebar-count content-center rounded-full bg-sidebar-count p-sidebar-count text-sidebar-count-foreground"
    >
      <Text pick={SIDEBAR_COUNT_PICK} step="base" className="tabular-nums">
        {count.toLocaleString()}
      </Text>
    </Center>
  );
}

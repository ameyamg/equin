import type { CSSProperties } from "react";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { defineScriptVarFamily } from "@plugins/primitives/plugins/css/plugins/script-var/web";
import { SidebarCount } from "../../web/components/sidebar-count";

/**
 * The sidebar-metrics / sidebar-palette count tokens (`--sidebar-count…`),
 * written on the pill case's box the way a theme writes them on its scope.
 */
const countTokens = defineScriptVarFamily({
  prefix: "--sidebar-count",
  reach: "subtree",
  why: "theme tokens the SidebarCount below reads; the exhibit stands in for a theme scope",
});

/** A theme's count pill: an 11px semibold number, 15px tall, padded 1px 7px, on a wash. */
const PILL_THEME: CSSProperties = {
  ...countTokens.of("-role").style("2xs"),
  ...countTokens.of("-emphasis").style("semibold"),
  ...countTokens.of("-height").style("15px"),
  ...countTokens.of("-pad").style("1px 7px"),
  ...countTokens.of("").style("var(--muted)"),
  ...countTokens.of("-foreground").style("var(--muted-foreground)"),
};

/** The count at the theme's defaults, and the same count under a pill theme. */
export default function SidebarCountExhibit() {
  return (
    <Stack direction="col" gap="md" className="p-lg">
      <Inline gap="sm" data-exhibit-case="default">
        <Text variant="label">Inbox</Text>
        <SidebarCount count={12} />
      </Inline>
      <Inline gap="sm" data-exhibit-case="pill" style={PILL_THEME}>
        <Text variant="label">Inbox</Text>
        <SidebarCount count={12} />
      </Inline>
    </Stack>
  );
}

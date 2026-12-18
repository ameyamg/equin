import type { CSSProperties } from "react";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { defineScriptVarFamily } from "@plugins/primitives/plugins/css/plugins/script-var/web";
import { NavCount } from "@plugins/primitives/plugins/app-shell/plugins/nav-count/web";

/**
 * The sidebar-metrics / sidebar-palette count tokens (`--sidebar-count…`),
 * written on a case's box the way a theme writes them on its scope.
 */
const countTokens = defineScriptVarFamily({
  prefix: "--sidebar-count",
  reach: "subtree",
  why: "theme tokens the NavCount below reads; the exhibit stands in for a theme scope",
});

/**
 * A mock's look: plain counts an 11px regular number, the attention count an
 * 11px semibold pill, 15px tall, padded 1px 7px, on the accent.
 */
const PILL_THEME: CSSProperties = {
  ...countTokens.of("-role").style("2xs"),
  ...countTokens.of("-emphasis").style("normal"),
  ...countTokens.of("-attention-emphasis").style("semibold"),
  ...countTokens.of("-attention-height").style("15px"),
  ...countTokens.of("-attention-pad").style("1px 7px"),
  ...countTokens.of("-attention").style("var(--primary)"),
  ...countTokens.of("-attention-foreground").style("var(--primary-foreground)"),
};

function Rows() {
  return (
    <>
      <Inline gap="sm">
        <Text variant="label">Inbox</Text>
        <NavCount counts={{ n: 12, tone: "attention", label: "12 to file" }} />
      </Inline>
      <Inline gap="sm">
        <Text variant="label">Recently saved</Text>
        <NavCount counts={150} />
      </Inline>
      <Inline gap="sm">
        <Text variant="label">Supervisors</Text>
        <NavCount
          counts={[
            { n: 3, tone: "live", label: "3 live sessions" },
            { n: 5, tone: "attention", label: "5 tasks waiting" },
          ]}
        />
      </Inline>
    </>
  );
}

/** Every tone at the theme's defaults, and the same counts under a pill theme. */
export default function SidebarCountExhibit() {
  return (
    <Stack direction="col" gap="md" className="p-lg">
      <Stack direction="col" gap="xs" data-exhibit-case="default">
        <Rows />
      </Stack>
      <Stack
        direction="col"
        gap="xs"
        data-exhibit-case="pill"
        style={PILL_THEME}
      >
        <Rows />
      </Stack>
    </Stack>
  );
}

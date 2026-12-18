import {
  isolatedExhibit,
  type Exhibit,
} from "@plugins/plugin-meta/plugins/exhibits/core";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";
import { Bar } from "../../web";

const ruleTop = defineScriptVar({
  name: "--bottom-bar-rule-top",
  reach: "subtree",
  why: "the exhibit box stands in for a theme scope; the bottom bar below reads it",
});
const ruleBottom = defineScriptVar({
  name: "--bottom-bar-rule-bottom",
  reach: "subtree",
  why: "the exhibit box stands in for a theme scope; the bottom bar below reads it",
});

/**
 * The values a theme writes to rule Jukebox's mock player band off the panes
 * above (proto-1792801597-cohp0r: `.player { border-top: 1px }`, nothing
 * under it). Written on the exhibit's box, as a theme's fragments write them
 * on its scope.
 */
const MOCK_PLAYER_RULE = {
  ...ruleTop.style("1px"),
  ...ruleBottom.style("0px"),
};

/** An app's bottom bar as app-shell draws it: the region, a sub-pane strip. */
function BottomBar({ id }: { id: string }) {
  return (
    <div className="bottom-bar-region bg-bottom-bar">
      <Bar tier="subpane" data-geo={id}>
        <Text>Now playing</Text>
      </Bar>
    </div>
  );
}

export const barExhibits: Exhibit[] = [
  // The theme's defaults: the bottom hairline every sub-pane strip draws.
  isolatedExhibit({
    id: "bar/bottom-bar-rule",
    label: "An app bottom bar's strip — theme defaults (bottom hairline)",
    widths: [360],
    render: () => <BottomBar id="bottom-bar-default" />,
  }),
  // The mock's player band: a top rule and none below.
  isolatedExhibit({
    id: "bar/bottom-bar-rule-top",
    label:
      "An app bottom bar's strip ruled on top (a theme's bottomBarRule values)",
    widths: [360],
    render: () => (
      <div style={MOCK_PLAYER_RULE}>
        <BottomBar id="bottom-bar-mock" />
      </div>
    ),
  }),
];

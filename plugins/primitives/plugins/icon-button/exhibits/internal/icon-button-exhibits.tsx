import {
  isolatedExhibit,
  type Exhibit,
} from "@plugins/plugin-meta/plugins/exhibits/core";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { IconButton, PrimaryActionLook } from "../../web";

const play = symbol("play-arrow");
const previous = symbol("skip-previous");
const next = symbol("skip-next");

const fill = defineScriptVar({
  name: "--primary-action",
  reach: "subtree",
  why: "the exhibit box stands in for a theme scope; the primary action below reads it",
});
const glyph = defineScriptVar({
  name: "--primary-action-foreground",
  reach: "subtree",
  why: "the exhibit box stands in for a theme scope; the primary action below reads it",
});
const shadow = defineScriptVar({
  name: "--shadow-primary-action",
  reach: "subtree",
  why: "the exhibit box stands in for a theme scope; the primary action below reads it",
});
const size = defineScriptVar({
  name: "--primary-action-size",
  reach: "subtree",
  why: "the exhibit box stands in for a theme scope; the primary action below reads it",
});
const edge = defineScriptVar({
  name: "--primary-action-border",
  reach: "subtree",
  why: "the exhibit box stands in for a theme scope; the primary action below reads it",
});

/**
 * The values a theme writes to draw the round primary action as an ink disc
 * (Jukebox's mock, proto-1792801597-cohp0r: `.ctrl .play`, 38px, page ink,
 * glyph in the background colour, no border, no shadow). Written here on the
 * exhibit's box, as a theme's fragments write them on its scope.
 */
const INK_DISC = {
  ...fill.style("var(--foreground)"),
  ...glyph.style("var(--background)"),
  ...shadow.style("0 0 #0000"),
  ...size.style("2.375rem"),
  ...edge.style("0px"),
};

/** A player bar's transport: ghost Previous / Next around the primary Play. */
function Transport() {
  return (
    <Stack direction="row" gap="sm" align="center">
      <IconButton icon={previous} label="Previous" />
      <PrimaryActionLook>
        <IconButton icon={play} label="Play" />
      </PrimaryActionLook>
      <IconButton icon={next} label="Next" />
    </Stack>
  );
}

export const iconButtonExhibits: Exhibit[] = [
  // The theme's defaults: the accent disc, raised, the `lg` icon control.
  isolatedExhibit({
    id: "icon-button/primary-action",
    label: "Primary action look — theme defaults (accent disc)",
    widths: [360],
    render: () => <Transport />,
  }),
  // The same component under a theme's ink-disc values.
  isolatedExhibit({
    id: "icon-button/primary-action-ink",
    label: "Primary action look — ink disc (a theme's tokens)",
    widths: [360],
    render: () => (
      <div style={INK_DISC}>
        <Transport />
      </div>
    ),
  }),
];

import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  Halo,
  haloElement,
  type HaloChildRadius,
  type HaloOptions,
  type HaloProps,
  type HaloRing,
  type HaloShape,
  type HaloSpread,
} from "./internal/halo";

export default {
  description:
    "The halo: <Halo spread> is a glow around something with no inside (a status dot, a knob, a thin line, a round button) that owns the room it is painted in — its spread is the wrapper's own padding, and the ring is drawn inside that wrapper, so a scroller or a neighbour cannot cut the glow without visibly cutting the thing it surrounds.",
  contributions: [],
} satisfies PluginDefinition;

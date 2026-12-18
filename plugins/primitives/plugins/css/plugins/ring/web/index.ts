import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { Ringed, type OverRing, type RingedProps } from "./internal/ring";

export default {
  description:
    "The over-content ring: <Ringed ring> is a positioned box that draws its ring(s) inside its edge and over its children (a drop target around rows, a cover frame around an image), on its own corners — so nothing around the box can cut a ring and nothing inside can hide it, and no ring exists without the box it rings.",
  contributions: [],
} satisfies PluginDefinition;

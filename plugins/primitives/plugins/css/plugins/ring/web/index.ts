import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { Ring, type RingProps, type RingWeight } from "./internal/ring";

export default {
  description:
    "The over-content ring: <Ring> is a ring drawn inside a positioned box and over its children (a drop target around rows, a cover frame around an image), on the box's own corners — so nothing around the box can cut it and nothing inside can hide it.",
  contributions: [],
} satisfies PluginDefinition;

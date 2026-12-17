import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { useAnchorAcrossResize } from "./use-anchor-across-resize";

export default {
  description:
    "useAnchorAcrossResize(box, anchorAttr): when `box` changes width (a sidebar resting as its icon rail, peeking, or back to full), every scroller inside it keeps the first marked element the reader saw at the same place on screen, instead of keeping its scroll offset in pixels while the content above re-lays out. Stands down on an owned scroller, so it keeps only a scroller inside the sidebar the owner does not own yet, until the last compensators go.",
  contributions: [],
} satisfies PluginDefinition;

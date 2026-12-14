import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { IconButton, type IconButtonProps } from "./components/icon-button";
export { PrimaryActionLook } from "./components/primary-action-look";

export default {
  description:
    "Ghost icon button with tooltip. Composes Button + Tooltip into a single component. PrimaryActionLook: the region hosting a view's one primary action (a card's Play) wraps it in this, and every IconButton inside draws as the round, filled, raised lg button — the action gives only its icon, label and handler.",
  contributions: [],
} satisfies PluginDefinition;

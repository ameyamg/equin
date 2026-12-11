import type { ComponentType } from "react";
import { defineRenderSlot } from "@plugins/primitives/plugins/slot-render/web";

export const JukeboxShell = {
  /**
   * Under the app's panes, on every view: the player bar (`jukebox/player`).
   * Rendered by the layout, so it stays while the panes change.
   */
  Footer: defineRenderSlot<{ component: ComponentType }>(),
};

import type { ComponentType } from "react";
import type { AppShellSidebarItem } from "@plugins/primitives/plugins/app-shell/web";
import { defineRenderSlot } from "@plugins/primitives/plugins/slot-render/web";

export const JukeboxShell = {
  /**
   * The app's sidebar (the shell's, beside the panes): Listen, All songs,
   * Inbox, Explore, the saved views, then the tag tree with its artists —
   * each the plugin's that owns the pane it opens.
   */
  Sidebar: defineRenderSlot<AppShellSidebarItem>({
    docLabel: (p) => p.title,
  }),
  /**
   * Under the app's panes, on every view: the player bar (`jukebox/player`).
   * Rendered by the layout, so it stays while the panes change.
   */
  Footer: defineRenderSlot<{ component: ComponentType }>(),
};

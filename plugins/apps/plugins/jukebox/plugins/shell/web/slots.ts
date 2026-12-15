import type {
  AppShellBottomBarItem,
  AppShellSidebarItem,
} from "@plugins/primitives/plugins/app-shell/web";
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
   * The app's bottom bar (the shell's, across the whole app under the
   * sidebar and the panes): the player bar (`jukebox/player`), so it stays
   * on every view while the panes change.
   */
  BottomBar: defineRenderSlot<AppShellBottomBarItem>(),
};

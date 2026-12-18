import { OwnScrollersBelow } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { FullPane } from "@plugins/layouts/plugins/full-pane/web";
import { AppShellLayout } from "@plugins/primitives/plugins/app-shell/web";
import { JukeboxShell } from "../slots";

/**
 * The Jukebox app's surface: the standard app shell — its sidebar
 * (`JukeboxShell.Sidebar`: Listen, the songs, the tag tree with the artists
 * nested under it) beside the full-pane renderer, and its bottom bar
 * (`JukeboxShell.BottomBar`: the player bar) across the whole app under both.
 */
export function JukeboxLayout() {
  return (
    <OwnScrollersBelow>
      <AppShellLayout
        sidebarSlot={JukeboxShell.Sidebar}
        bottomBarSlot={JukeboxShell.BottomBar}
      >
        <FullPane />
      </AppShellLayout>
    </OwnScrollersBelow>
  );
}

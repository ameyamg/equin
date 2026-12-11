import { FullPane } from "@plugins/layouts/plugins/full-pane/web";
import { AppShellLayout } from "@plugins/primitives/plugins/app-shell/web";

/**
 * The Jukebox app's surface: the standard app shell around the full-pane
 * renderer. The library step gives it its sidebar (views, the tag tree with
 * the artists nested under it).
 */
export function JukeboxLayout() {
  return (
    <AppShellLayout>
      <FullPane />
    </AppShellLayout>
  );
}

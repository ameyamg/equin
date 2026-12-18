import { FullPane } from "@plugins/layouts/plugins/full-pane/web";
import { AppShellLayout } from "@plugins/primitives/plugins/app-shell/web";

/**
 * The Image Studio's surface: the sidebar-less app shell around the full-pane
 * renderer. The gallery registers the index pane, the canvas its own pane;
 * one fills the surface at a time.
 */
export function ImageStudioLayout() {
  return (
    <AppShellLayout>
      <FullPane />
    </AppShellLayout>
  );
}

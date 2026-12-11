import { FullPane } from "@plugins/layouts/plugins/full-pane/web";
import { AppShellLayout } from "@plugins/primitives/plugins/app-shell/web";
import { Column } from "@plugins/primitives/plugins/css/plugins/column/web";
import { JukeboxShell } from "../slots";

/**
 * The Jukebox app's surface: the standard app shell around the full-pane
 * renderer, with the footer (the player bar) under the panes — so it stays
 * while the panes change. The library step gives it its sidebar (views, the
 * tag tree with the artists nested under it).
 */
export function JukeboxLayout() {
  return (
    <AppShellLayout>
      <Column
        className="size-full"
        scrollBody={false}
        body={<FullPane />}
        footer={
          <JukeboxShell.Footer.Render>
            {(f) => <f.component />}
          </JukeboxShell.Footer.Render>
        }
      />
    </AppShellLayout>
  );
}

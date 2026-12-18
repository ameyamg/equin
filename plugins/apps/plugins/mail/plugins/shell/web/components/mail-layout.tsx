import { OwnScrollersBelow } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { MillerColumns } from "@plugins/layouts/plugins/miller/web";
import { AppShellLayout } from "@plugins/primitives/plugins/app-shell/web";
import { ComposeSurface } from "@plugins/apps/plugins/mail/plugins/compose/web";
import { MailShell } from "../slots";

/**
 * The Mail app's surface: the standard app shell — its sidebar
 * (`MailShell.Sidebar`: the views and labels) beside the column renderer
 * (the threads list, the index pane, and beside it the thread being read) —
 * with the compose surface (compose windows, the outbox) over all of it.
 * `MailShell.Provider` wraps both, so the sidebar and the list read the same
 * state (the Mail surface's views).
 */
export function MailLayout() {
  return (
    <OwnScrollersBelow>
      <ComposeSurface>
        <MailShell.Provider.Wrap>
          <AppShellLayout sidebarSlot={MailShell.Sidebar}>
            <MillerColumns />
          </AppShellLayout>
        </MailShell.Provider.Wrap>
      </ComposeSurface>
    </OwnScrollersBelow>
  );
}

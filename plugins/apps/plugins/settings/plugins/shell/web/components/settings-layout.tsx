import { OwnScrollersBelow } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { MillerColumns } from "@plugins/layouts/plugins/miller/web";
import { AppShellLayout } from "@plugins/primitives/plugins/app-shell/web";
import { Settings } from "../slots";

export function SettingsLayout() {
  return (
    <OwnScrollersBelow>
      <AppShellLayout sidebarSlot={Settings.Sidebar}>
        <MillerColumns />
      </AppShellLayout>
    </OwnScrollersBelow>
  );
}

import {
  Pane,
  PaneChrome,
  defineRoute,
} from "@plugins/primitives/plugins/pane/web";
import { settingsApp } from "@plugins/apps/plugins/settings/plugins/shell/core";
import { PrivilegedAccessView } from "./components/privileged-access-view";

const privilegedAccessRoute = defineRoute({
  id: "privileged-access",
  segment: "privileged-access",
});

/** Settings → Privileged access: main's write gate, its requests, approvers, audit and watch list. */
export const privilegedAccessPane = Pane.define({
  route: privilegedAccessRoute,
  app: settingsApp,
  component: PrivilegedAccessBody,
  title: "Privileged access",
});

function PrivilegedAccessBody() {
  return (
    <PaneChrome pane={privilegedAccessPane} layout="flow">
      <PrivilegedAccessView />
    </PaneChrome>
  );
}

import {
  Pane,
  PaneChrome,
  defineRoute,
} from "@plugins/primitives/plugins/pane/web";
import { agentManagerApp } from "@plugins/apps/plugins/agent-manager/plugins/shell/core";
import { WelcomeView } from "./components/welcome-view";

export const welcomePane = Pane.define({
  title: "Home",
  route: defineRoute({ id: "welcome", segment: "" }),
  app: agentManagerApp,
  // Index/landing pane for the agent-manager app, reached at its bare root
  // (`/agents`). Scoping it stops welcome being a global fallback that bleeds
  // into every other app.
  appIndex: true,
  component: WelcomeBody,
});

function WelcomeBody() {
  return (
    <PaneChrome pane={welcomePane} layout="fill">
      <WelcomeView />
    </PaneChrome>
  );
}

/**
 * Home as a column: what the index becomes when something on it (a task
 * chip) opens a pane beside it — `/agents/home/t/<id>`, Home still on the
 * left. Closing the pane beside it returns to the bare `/agents`. Wears the
 * index's header (one header, one contribution list).
 */
export const welcomeColumnPane = Pane.define({
  title: "Home",
  route: defineRoute({ id: "welcome-column", segment: "home" }),
  app: agentManagerApp,
  columnOf: welcomePane,
  actions: welcomePane.Actions,
  component: WelcomeColumnBody,
});

function WelcomeColumnBody() {
  return (
    <PaneChrome pane={welcomeColumnPane} layout="fill">
      <WelcomeView />
    </PaneChrome>
  );
}

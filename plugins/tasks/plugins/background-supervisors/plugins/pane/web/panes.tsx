import type { ReactElement } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  Pane,
  PaneChrome,
  resolveFrom,
  useOpenPane,
  type ResolveResult,
} from "@plugins/primitives/plugins/pane/web";
import { PLAIN_GESTURE } from "@plugins/primitives/plugins/link-gesture/core";
import { agentManagerApp } from "@plugins/apps/plugins/agent-manager/plugins/shell/core";
import { backgroundSupervisors } from "@plugins/tasks/plugins/background-supervisors/core";
import {
  backgroundSupervisorRoute,
  supervisorsRoute,
  supervisorsSharedRoute,
} from "../core";
import { SupervisorsList } from "./components/supervisors-list";
import { RoleDetail } from "./components/role-detail";
import { SharedDetail } from "./components/shared-detail";

// Panes are declared first so their types are known before the component
// bodies reference them (the bodies are hoisted function declarations).

export const supervisorsPane = Pane.define({
  title: "Supervisors",
  route: supervisorsRoute,
  app: agentManagerApp,
  component: SupervisorsBody,
});

function useResolveRole({ roleId }: { roleId: string }): ResolveResult {
  return resolveFrom(useLive(backgroundSupervisors), (roles) =>
    roles.some((r) => r.id === roleId),
  );
}

/** The role's name, once the roles are known. */
function useRoleTitle({ roleId }: { roleId: string }): string | undefined {
  return foldResource(useLive(backgroundSupervisors), {
    loading: () => undefined,
    error: () => undefined,
    ready: (roles) => roles.find((r) => r.id === roleId)?.name,
  });
}

// One role (/agents/supervisors/role/<id>): every setting inline, its
// session, its backlog and its session history.
export const backgroundSupervisorPane = Pane.define({
  route: backgroundSupervisorRoute,
  app: agentManagerApp,
  useResolve: useResolveRole,
  title: { useText: useRoleTitle },
  component: BackgroundSupervisorBody,
});

// The pinned "Supervisor instructions" entry: the prompts every supervisor shares.
export const supervisorsSharedPane = Pane.define({
  title: "Shared supervisor prompts",
  route: supervisorsSharedRoute,
  app: agentManagerApp,
  component: SupervisorsSharedBody,
});

function SupervisorsBody(): ReactElement {
  const openPane = useOpenPane();
  const roleId = backgroundSupervisorPane.useRouteEntry()?.params.roleId;
  const shared = supervisorsSharedPane.useRouteEntry() !== null;
  return (
    <PaneChrome pane={supervisorsPane} layout="flow" ownScroll>
      <SupervisorsList
        selected={shared ? "all" : roleId}
        linkToRole={(id) =>
          openPane.to(
            backgroundSupervisorPane,
            { roleId: id },
            { mode: "push" },
          )
        }
        linkToShared={() =>
          openPane.to(supervisorsSharedPane, {}, { mode: "push" })
        }
        onCreated={(id) =>
          openPane
            .to(backgroundSupervisorPane, { roleId: id }, { mode: "push" })
            .open(PLAIN_GESTURE)
        }
      />
    </PaneChrome>
  );
}

function BackgroundSupervisorBody(): ReactElement {
  const { roleId } = backgroundSupervisorPane.useParams();
  const openPane = useOpenPane();
  return (
    <PaneChrome pane={backgroundSupervisorPane} layout="flow" ownScroll>
      <RoleDetail
        roleId={roleId}
        linkToShared={() =>
          openPane.to(supervisorsSharedPane, {}, { mode: "push" })
        }
      />
    </PaneChrome>
  );
}

function SupervisorsSharedBody(): ReactElement {
  return (
    <PaneChrome pane={supervisorsSharedPane} layout="flow" ownScroll>
      <SharedDetail />
    </PaneChrome>
  );
}

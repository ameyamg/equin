import type { ReactNode } from "react";
import { appFamilyMembers, familyMemberKey } from "@plugins/apps-core/core";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useCurrentAppId, usePathname } from "@plugins/apps-core/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { AppShellLayout } from "@plugins/primitives/plugins/app-shell/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Placeholder } from "@plugins/primitives/plugins/css/plugins/placeholder/web";
import { projectView } from "@plugins/apps/plugins/projects/plugins/family/core";
import {
  PROJECT_APP_FAMILY,
  projectsApp,
} from "@plugins/apps/plugins/projects/plugins/shell/core";
import { Projects } from "../slots";

/**
 * The project a surface shows: its own app's (`project.<id>`), or — on the
 * host app, which answers a project's URL while the projects are not read
 * yet or once it is no longer registered — the first segment under the
 * host's base path.
 */
function useShownProject(): string | undefined {
  const appId = useCurrentAppId();
  const pathname = usePathname();
  const member =
    appId === undefined
      ? undefined
      : familyMemberKey(PROJECT_APP_FAMILY, appId);
  if (member !== undefined) return member;
  const under = pathname.startsWith(`${projectsApp.basePath}/`)
    ? pathname.slice(projectsApp.basePath.length + 1).split(/[/;]/)[0]
    : undefined;
  return under === "" ? undefined : under;
}

/**
 * Every project app's surface (and the host's): one page — the project's
 * name and repository, then its sections (`Projects.Section`).
 */
export function ProjectsLayout() {
  const project = useShownProject();
  return (
    <AppShellLayout>
      {project === undefined ? (
        <StandIn>
          <Placeholder>
            Each registered project is its own app — open one from the rail,
            Home or Isle.
          </Placeholder>
        </StandIn>
      ) : (
        <ProjectPage project={project} />
      )}
    </AppShellLayout>
  );
}

function ProjectPage({ project }: { project: string }) {
  const appId = useCurrentAppId();
  const read = useLive(projectView, { project });
  return foldResource(read, {
    loading: () => <StandIn>{<Loading variant="block" />}</StandIn>,
    error: (error) => {
      throw error;
    },
    unavailable: (message) => (
      <StandIn>
        <Placeholder>{message}</Placeholder>
      </StandIn>
    ),
    ready: (view) => {
      if (view.kind === "not-registered") {
        return (
          <StandIn>
            <Placeholder>
              No project “{project}” is registered (Settings → Config →
              projects).
            </Placeholder>
          </StandIn>
        );
      }
      // On the host, a project that IS registered is its own app's to
      // show: the tab moves onto it as soon as the members are read.
      if (appId === projectsApp.id) return <AwaitingMember />;
      return (
        <Part.Pane layout="page">
          <Stack gap="lg">
            <Stack gap="2xs">
              <Text variant="title" as="h1">
                {view.name}
              </Text>
              <Text tone="muted">{view.path}</Text>
            </Stack>
            <Projects.Section.Render>
              {(section) => <section.component project={view} />}
            </Projects.Section.Render>
          </Stack>
        </Part.Pane>
      );
    },
  });
}

/**
 * The host's stand-in for a registered project whose app is not known yet:
 * loading while the family's members are, their read's failure thrown (the
 * tab would otherwise wait for a member that never arrives).
 */
function AwaitingMember() {
  const read = useLive(appFamilyMembers);
  return foldResource(read, {
    loading: () => <StandIn>{<Loading variant="block" />}</StandIn>,
    error: (error) => {
      throw error;
    },
    ready: () => <StandIn>{<Loading variant="block" />}</StandIn>,
  });
}

/** A state in place of the page's whole body. */
function StandIn({ children }: { children: ReactNode }) {
  return (
    <Part.Pane layout="page">
      <Part.StandIn>{children}</Part.StandIn>
    </Part.Pane>
  );
}

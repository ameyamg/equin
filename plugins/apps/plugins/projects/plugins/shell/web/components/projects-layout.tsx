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
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { linkProps } from "@plugins/primitives/plugins/link-gesture/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { projectView } from "@plugins/apps/plugins/projects/plugins/family/core";
import {
  PROJECT_APP_FAMILY,
  projectsApp,
} from "@plugins/apps/plugins/projects/plugins/shell/core";
import { Projects, type RegisteredProjectView } from "../slots";
import { projectDebugPane } from "../panes";

const debugIcon = symbol("bug-report");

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
 * Every project app's surface (and the host's): one page — the app's name,
 * its `Projects.AppSection` sections and a link to its page in Debug.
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
      // A repository whose manifest declares no `app` is no app (no member
      // will ever come): a workspace for agents, its page in Debug.
      if (view.play.kind === "no-app") {
        return (
          <StandIn>
            <Stack gap="sm" align="center">
              <Placeholder>{notAnApp(view)}</Placeholder>
              <DebugPageLink project={view.id} />
            </Stack>
          </StandIn>
        );
      }
      // On the host, a project that IS an app is its own app's to show: the
      // tab moves onto it as soon as the members are read.
      if (appId === projectsApp.id) return <AwaitingMember />;
      // The app's own page: what its tile opens while its game cannot (not
      // built yet, or no content host here) — Play / Build, then its page in
      // Debug.
      return (
        <Part.Pane layout="page">
          <Stack gap="lg">
            <Text variant="title" as="h1">
              {view.name}
            </Text>
            <Projects.AppSection.Render>
              {(section) => <section.component project={view} />}
            </Projects.AppSection.Render>
            <Stack direction="row" gap="xs">
              <DebugPageLink project={view.id} />
            </Stack>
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

/** Why a registered repository is no app, from what its manifest says. */
function notAnApp(view: RegisteredProjectView): string {
  const file = ".equin/project.json";
  switch (view.manifest.kind) {
    case "missing":
      return `“${view.name}” is not an app: it has no ${file}.`;
    case "invalid":
      return `“${view.name}” is not an app while its ${file} is invalid: ${view.manifest.reason}`;
    case "ok":
      return `“${view.name}” is not an app: its ${file} declares no \`app\` block.`;
  }
}

/** The project's page in Debug → Projects (its repository, runs, tasks, commands). */
function DebugPageLink({ project }: { project: string }) {
  const openPane = useOpenPane();
  return (
    <Button
      variant="outline"
      {...linkProps(
        openPane.to(projectDebugPane, { project }, { mode: "push" }),
      )}
    >
      <Icon icon={debugIcon} />
      Project page in Debug
    </Button>
  );
}

/** A state in place of the page's whole body. */
function StandIn({ children }: { children: ReactNode }) {
  return (
    <Part.Pane layout="page">
      <Part.StandIn>{children}</Part.StandIn>
    </Part.Pane>
  );
}

import { useMemo, type ReactNode } from "react";
import { useConfigResult } from "@plugins/config_v2/web";
import {
  projectsConfig,
  registeredProjects,
  type Project,
} from "@plugins/conversations/plugins/workspace/core";
import { appFamilyMembers } from "@plugins/apps-core/core";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  foldResource,
  mapResource,
  useCombinedResources,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  DataView,
  defineDataView,
  type FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import type { LinkTarget } from "@plugins/primitives/plugins/link-gesture/core";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Placeholder } from "@plugins/primitives/plugins/css/plugins/placeholder/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { projectView } from "@plugins/apps/plugins/projects/plugins/family/core";
import { PROJECT_APP_FAMILY } from "../../core";
import { Projects } from "../slots";

// Marker scraped by codegen (data-views.generated.ts). Must live in web/**.
const DEBUG_PROJECTS_VIEW = defineDataView("apps.projects.debug-projects");

const NO_ROWS: ProjectRow[] = [];

interface ProjectRow {
  id: string;
  name: string;
  path: string;
  /** Its manifest declares an `app` block: it is an app (a tile). */
  isApp: boolean;
}

/**
 * Debug → Projects: every repository registered in Settings → Config →
 * projects — an app (its manifest declares `app`) or a workspace for agents
 * only. Each row opens the project's page.
 */
export function DebugProjectsList({
  openProject,
}: {
  openProject: (id: string) => LinkTarget;
}) {
  // Which are apps: the family's members — not known until read, so the
  // rows load until both are.
  const read = useCombinedResources({
    config: useConfigResult(projectsConfig),
    members: useLive(appFamilyMembers),
  });
  const rows = mapResource(read, ({ config, members }) => {
    const apps = new Set(
      members
        .find((f) => f.family === PROJECT_APP_FAMILY)
        ?.members.map((m) => m.key) ?? [],
    );
    return registeredProjects(config.projects).map(
      (p: Project): ProjectRow => ({
        id: p.id,
        name: p.name,
        path: p.path,
        isApp: apps.has(p.id),
      }),
    );
  });
  const fields = useMemo<FieldDef<ProjectRow>[]>(
    () => [
      {
        id: "name",
        label: "Project",
        type: "text",
        primary: true,
        value: (r) => r.name,
        sortable: true,
        width: "minmax(0,1fr)",
      },
      {
        id: "path",
        label: "Repository",
        type: "text",
        value: (r) => r.path,
        cell: (r) => (
          <span className="truncate font-mono text-muted-foreground">
            {r.path}
          </span>
        ),
        width: "minmax(0,2fr)",
      },
      {
        id: "app",
        label: "App",
        type: "enum",
        value: (r) => (r.isApp ? "app" : "workspace"),
        options: [
          { value: "app", label: "App" },
          { value: "workspace", label: "Workspace only" },
        ],
        sortable: true,
        filterable: true,
        width: "9rem",
      },
    ],
    [],
  );
  return (
    <DataView<ProjectRow>
      rows={foldResource(rows, {
        ready: (d) => d,
        loading: () => NO_ROWS,
        error: () => NO_ROWS,
      })}
      readiness={rows}
      fields={fields}
      rowKey={(r) => r.id}
      views={["table", "list"]}
      storageKey={DEBUG_PROJECTS_VIEW}
      rowActivation={(r) => openProject(r.id)}
      searchAccessor={(r) => `${r.id} ${r.name} ${r.path}`}
      emptyState={
        <>
          No repository is registered (Settings → Config → projects, or the
          Workspace pill&apos;s Add a repository…).
        </>
      }
    />
  );
}

/**
 * One project's page in Debug: its name and repository, then its
 * `Projects.Section` cards.
 */
export function DebugProjectPage({ project }: { project: string }) {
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
    ready: (view) =>
      view.kind === "not-registered" ? (
        <StandIn>
          <Placeholder>
            No project “{project}” is registered (Settings → Config → projects).
          </Placeholder>
        </StandIn>
      ) : (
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
      ),
  });
}

function StandIn({ children }: { children: ReactNode }) {
  return <Part.StandIn>{children}</Part.StandIn>;
}

import type { ReactElement } from "react";
import {
  Pane,
  PaneChrome,
  useOpenPane,
  type ResolveResult,
} from "@plugins/primitives/plugins/pane/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { projectView } from "@plugins/apps/plugins/projects/plugins/family/core";
import { debugApp } from "@plugins/apps/plugins/debug/plugins/shell/core";
import { projectDebugRoute, projectsDebugRoute } from "../core";
import {
  DebugProjectPage,
  DebugProjectsList,
} from "./components/debug-projects";

export const projectsDebugPane = Pane.define({
  title: "Projects",
  route: projectsDebugRoute,
  app: debugApp,
  component: ProjectsDebugBody,
  chrome: { history: true },
});

/** A project's page exists while the project is registered. */
function useResolveProject({ project }: { project: string }): ResolveResult {
  return foldResource(useLive(projectView, { project }), {
    loading: (): ResolveResult => ({ status: "pending" }),
    error: (error): ResolveResult => ({ status: "error", error }),
    // No machine here: the page says so (its own read of the same value).
    unavailable: (): ResolveResult => ({ status: "found" }),
    ready: (view): ResolveResult => ({
      status: view.kind === "project" ? "found" : "missing",
    }),
  });
}

/** The project's name, once read. */
export function useProjectTitle({
  project,
}: {
  project: string;
}): string | undefined {
  return foldResource(useLive(projectView, { project }), {
    loading: () => undefined,
    error: () => undefined,
    unavailable: () => undefined,
    ready: (view) => (view.kind === "project" ? view.name : undefined),
  });
}

export const projectDebugPane = Pane.define({
  route: projectDebugRoute,
  app: debugApp,
  component: ProjectDebugBody,
  useResolve: useResolveProject,
  title: { useText: useProjectTitle },
});

function ProjectsDebugBody(): ReactElement {
  const openPane = useOpenPane();
  return (
    <PaneChrome pane={projectsDebugPane} layout="fill" ownScroll>
      <DebugProjectsList
        openProject={(project) =>
          openPane.to(
            projectDebugPane,
            { project },
            { mode: "push", side: "right" },
          )
        }
      />
    </PaneChrome>
  );
}

function ProjectDebugBody(): ReactElement {
  const { project } = projectDebugPane.useParams();
  return (
    <PaneChrome pane={projectDebugPane} layout="page" ownScroll>
      <DebugProjectPage project={project} />
    </PaneChrome>
  );
}

import type { ReactElement } from "react";
import { Pane, PaneChrome } from "@plugins/primitives/plugins/pane/web";
import { projectAppRoute, projectsApp, projectsHomeRoute } from "../core";
import { useProjectTitle } from "./panes";
import { ProjectPage, ProjectsHome } from "./components/projects-layout";

/** The projects host's bare root: says each project is its own app. */
export const projectsHomePane = Pane.define({
  route: projectsHomeRoute,
  app: projectsApp,
  appIndex: true,
  title: "Projects",
  component: ProjectsHomeBody,
});

/**
 * A project app's page — the index of every member of the project family
 * (`/projects/<id>`), handed the project as its `project` param. The host
 * draws it too while a project's URL waits on it (not read yet, no longer
 * registered, or no app).
 */
export const projectAppPane = Pane.defineMembersIndex({
  route: projectAppRoute,
  app: projectsApp,
  members: "project",
  title: { useText: useProjectTitle, fallback: "Project" },
  component: ProjectAppBody,
});

function ProjectsHomeBody(): ReactElement {
  return (
    <PaneChrome pane={projectsHomePane} layout="page" ownScroll>
      <ProjectsHome />
    </PaneChrome>
  );
}

function ProjectAppBody(): ReactElement {
  const { project } = projectAppPane.useParams();
  return (
    <PaneChrome pane={projectAppPane} layout="page" ownScroll>
      <ProjectPage project={project} />
    </PaneChrome>
  );
}

import { defineRoute } from "@plugins/primitives/plugins/pane/core";

/**
 * Debug → Projects: every registered repository (an app or not). In `core/`
 * so a link to a project's page can be built without the web barrel.
 */
export const projectsDebugRoute = defineRoute({
  id: "projects-debug",
  segment: "projects",
});

/**
 * Debug → Projects → one project's page: its `Projects.Section` cards (Web
 * export, Repository, Runs, Tasks, Commands). The segment is `project/:project`
 * (segments are globally unique once param names are erased).
 */
export const projectDebugRoute = defineRoute({
  id: "project-debug",
  segment: "project/:project",
  parent: projectsDebugRoute,
});

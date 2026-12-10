import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Apps } from "@plugins/apps-core/web";
import { PROJECT_APP_FAMILY, projectsApp } from "../core";
import { ProjectsLayout } from "./components/projects-layout";
import { Projects } from "./slots";

export { Projects } from "./slots";
export type {
  ProjectSectionContribution,
  RegisteredProjectView,
} from "./slots";

export default {
  description:
    "The projects' app shell: the unlisted /projects host app and the 'project' app family (Apps.AppFamily) — every registered project its own app at /projects/<id>, one page: its name and repository, then its Projects.Section sections. The host answers a project's URL while the projects are not read yet (loading) and for one no longer registered (says so).",
  slots: Projects,
  contributions: [
    Apps.App({ app: projectsApp, component: ProjectsLayout }),
    Apps.AppFamily({
      id: PROJECT_APP_FAMILY,
      host: projectsApp,
      component: ProjectsLayout,
    }),
  ],
} satisfies PluginDefinition;

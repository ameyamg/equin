import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Apps } from "@plugins/apps-core/web";
import { DebugApp } from "@plugins/apps/plugins/debug/plugins/shell/web";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { PROJECT_APP_FAMILY, projectPlayDocument, projectsApp } from "../core";
import { ProjectsLayout } from "./components/projects-layout";
import { projectDebugPane, projectsDebugPane } from "./panes";
import { projectAppPane, projectsHomePane } from "./app-panes";
import { Projects } from "./slots";

export { Projects } from "./slots";
export type {
  ProjectSectionContribution,
  RegisteredProjectView,
} from "./slots";

export default {
  description:
    "The projects' app shell: the unlisted /projects host app and the 'project' app family (Apps.AppFamily) — every registered project whose manifest declares an `app` block is its own app at /projects/<id>; once its web export is built, its tile opens the game itself (the family's contentPage: the export's index.html on the content host, top-level in a new browser tab, cross-origin isolated). Its own page (what the tile opens while the game cannot: not built yet, or no content host here) is its name, its Projects.AppSection sections (Play / Build) and a link to its page in Debug. Debug → Projects lists every registered repository (an app or a workspace only), each opening its page: the Projects.Section cards. The host answers a project's URL while the projects are not read yet (loading) and for one no longer registered or no longer an app (says so).",
  slots: {
    ...Projects,
    projectsDebug: projectsDebugPane,
    projectDebug: projectDebugPane,
    projectsHome: projectsHomePane,
    projectApp: projectAppPane,
  },
  contributions: [
    Apps.App({ app: projectsApp, component: ProjectsLayout }),
    Apps.AppFamily({
      id: PROJECT_APP_FAMILY,
      host: projectsApp,
      component: ProjectsLayout,
      contentPage: projectPlayDocument,
    }),
    Pane.Register({ pane: projectsHomePane }),
    Pane.Register({ pane: projectAppPane }),
    Pane.Register({ pane: projectsDebugPane }),
    Pane.Register({ pane: projectDebugPane }),
    DebugApp.Sidebar({
      id: "projects",
      title: "Projects",
      icon: symbol("deployed-code"),
      opens: { pane: projectsDebugPane, params: {} },
    }),
  ],
} satisfies PluginDefinition;

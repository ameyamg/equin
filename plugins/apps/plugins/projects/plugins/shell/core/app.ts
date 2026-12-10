import { defineApp } from "@plugins/primitives/plugins/pane/core";
import { symbol } from "@plugins/ui/plugins/icons/core";

/**
 * The host app every project app sits under: `/projects/<id>` is project
 * `<id>`'s own app (an `Apps.AppFamily` member, `project.<id>`). Unlisted —
 * never picked from a launcher; it answers a project's URL while the
 * projects are not read yet, and for a project that is no longer registered.
 */
export const projectsApp = defineApp({
  id: "projects",
  name: "Projects",
  basePath: "/projects",
  icon: symbol("deployed-code"),
  listed: false,
});

/** The app family of the registered projects: app ids `project.<id>`. */
export const PROJECT_APP_FAMILY = "project";

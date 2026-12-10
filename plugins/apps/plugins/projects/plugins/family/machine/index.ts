import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  projectAppFamily,
  projectFilesWatcher,
  projectViewServed,
} from "./internal/family";

export { readProjectManifest } from "./internal/manifest";

export default {
  description:
    "The registered projects as an app family (Apps.AppFamily 'project', hosted by the unlisted /projects app): every project in Settings → Config → projects is a member — its app id project.<id>, its base path /projects/<id> — branded by its .equin/project.json `app` block (read through the project runner's readProjectFile — one manifest schema) (name, a Material Symbols icon checked against the installed sets, else the default glyph). projects.project (per project) is what its app shows: the repository, what the manifest declares (its commands and app), whether the web export's index.html is built, and the tip of its main. Both follow the projects config and, through the projects.project-files watcher, each repository's manifest and export; a page's value also follows main's ref.",
  register: [projectFilesWatcher],
  contributions: [projectAppFamily, ...projectViewServed.declare],
} satisfies MachinePluginDefinition;

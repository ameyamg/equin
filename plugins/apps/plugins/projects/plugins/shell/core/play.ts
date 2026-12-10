import {
  blob,
  contentPath,
  defineEndpoint,
  type ContentPath,
} from "@plugins/infra/plugins/endpoints/core";

/** The file Play opens: a web export's page. */
export const PLAY_ENTRY_FILE = "index.html";

/**
 * One file of a project's web export (the folder its manifest's `app.dir`
 * names, in the repository's own checkout on main). Content: a page the
 * project built, not reviewed equin code — served only on the content host,
 * on an origin of its own per project (`project-<id>.content.localhost`, so
 * no project and no prototype ever share one), and answered with
 * `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy:
 * require-corp`: opened top-level, the page is cross-origin isolated, which a
 * threaded export (SharedArrayBuffer) needs. The router matches each param as
 * one segment, so an export folder is flat (a Godot web export is).
 */
export const getProjectPlayFile = defineEndpoint({
  route: "GET /api/projects/:project/play/:file",
  access: {
    content:
      "a project's web export: pages the project built (a game), not reviewed equin code",
    item: "project",
    itemPrefix: "project-",
  },
  needsMachine: { feature: "Play" },
  response: blob(),
});

/** The page Play opens for a project: its export's `index.html`. */
export function projectPlayDocument(project: string): ContentPath {
  return contentPath(getProjectPlayFile, {
    project,
    file: PLAY_ENTRY_FILE,
  });
}

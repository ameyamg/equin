import { join } from "node:path";
import { getConfig, watchConfig } from "@plugins/config_v2/server";
import {
  findProject,
  projectsConfig,
  registeredProjects,
  type Project,
} from "@plugins/conversations/plugins/workspace/core";
import { Apps } from "@plugins/apps-core/server";
import type { AppFamilyMember } from "@plugins/apps-core/core";
import { defineFileWatcher } from "@plugins/infra/plugins/file-watcher/server";
import { serveValue } from "@plugins/network/plugins/live/machine";
import { isSavedSymbolName } from "@plugins/ui/plugins/icons/plugins/saved-names/core";
import {
  symbol,
  type SymbolName,
  type SymbolRef,
} from "@plugins/ui/plugins/icons/core";
import {
  PROJECT_APP_FAMILY,
  projectsApp,
} from "@plugins/apps/plugins/projects/plugins/shell/core";
import {
  projectView,
  type ProjectManifestRead,
  type ProjectView,
} from "../../core";
import { PROJECT_FILE } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";
import { readMainHead, watchMainHead } from "./main-head";
import { isFile, readProjectManifest } from "./manifest";

/** The page a web export opens on (Play's entry, `play/core`'s PLAY_ENTRY_FILE). */
const PLAY_INDEX = "index.html";

/** The glyph a project app wears when its manifest names none it can draw. */
const DEFAULT_PROJECT_ICON = symbol("deployed-code");

/**
 * The icon a manifest names, when the installed sets draw it. Material's
 * own spelling (`stadia_controller`) is accepted for the base name
 * (`stadia-controller`).
 *
 * The cast: `AppRef.icon` is a `SymbolRef`, whose name type is the build's
 * literal set; this name is checked against the installed sets instead
 * (`isSavedSymbolName` — the same `SymbolName` list), and a `symbol` icon of
 * any installed name is drawn at run time (`icons.runtime-symbols`).
 * No flaw: a name read from a file can only be checked at run time.
 */
function manifestIcon(name: string | undefined): SymbolRef | undefined {
  if (name === undefined) return undefined;
  const base = name.replaceAll("_", "-");
  return isSavedSymbolName(base)
    ? { kind: "symbol", name: base as unknown as SymbolName }
    : undefined;
}

/** A project as its app: always a member — the manifest only brands it. */
function memberOf(
  project: Project,
  manifest: ProjectManifestRead,
): AppFamilyMember {
  const app = manifest.kind === "ok" ? (manifest.app ?? undefined) : undefined;
  return {
    key: project.id,
    name: app?.name ?? project.name,
    icon: manifestIcon(app?.icon) ?? DEFAULT_PROJECT_ICON,
  };
}

function projects(): readonly Project[] {
  return registeredProjects(getConfig(projectsConfig).projects);
}

/**
 * Notices a registered repository's manifest and its web export's
 * `index.html` changing, so the project's app (name, icon) and its Play
 * button follow the repository. Only `.json` / `.html` reach the handler;
 * it keeps the two paths that matter.
 */
export const projectFilesWatcher = defineFileWatcher({
  name: "projects.project-files",
  description:
    "Notices a registered project's .equin/project.json or its web export's index.html changing, so its app's name, icon and Play button follow the repository.",
  extensions: [".json", ".html"],
  debounceMs: 200,
});

/**
 * Hear every change that can move what a project's app shows: its manifest
 * and its export's `index.html` (the folder the manifest names now — read
 * again whenever the manifest changes) and, for its page (`head`), its
 * `main`'s ref. Returns the disposer.
 */
function watchProjectFiles(
  project: Project,
  onChange: () => void,
  head: boolean,
): () => void {
  const manifest = join(project.path, PROJECT_FILE);
  let exportIndex: string | undefined;
  const readExportIndex = async () => {
    const read = await readProjectManifest(project.path);
    exportIndex =
      read.kind === "ok" && read.app !== null
        ? join(project.path, read.app.dir, PLAY_INDEX)
        : undefined;
  };
  let disposed = false;
  let stop: (() => void) | undefined;
  void readExportIndex()
    .then(() =>
      projectFilesWatcher.start({
        dirs: [project.path],
        label: project.id,
        onChange: async (events) => {
          if (events.some((e) => e.path === manifest)) {
            await readExportIndex();
            onChange();
          } else if (events.some((e) => e.path === exportIndex)) {
            onChange();
          }
        },
        onLost: () => onChange(),
      }),
    )
    .then(
      (watcher) => {
        if (disposed) void watcher.stop();
        else stop = () => void watcher.stop();
      },
      (err: unknown) => {
        // The repository's folder gone (moved, deleted): nothing to watch,
        // and its app now says so. Anything else stays loud.
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "ENOTDIR") onChange();
        else throw err;
      },
    );
  let stopHead: (() => void) | undefined;
  if (head) {
    void watchMainHead(project.path, onChange).then((release) => {
      if (disposed) release();
      else stopHead = release;
    });
  }
  return () => {
    disposed = true;
    stop?.();
    stopHead?.();
  };
}

/**
 * Hear the projects config and every registered project's files; re-armed
 * when the config changes (a project added or removed). Returns the disposer.
 */
function watchProjects(onChange: () => void, only?: string): () => void {
  // One project's page shows its main head; the family's members do not.
  const head = only !== undefined;
  let fileWatches: (() => void)[] = [];
  const arm = () => {
    for (const stop of fileWatches) stop();
    fileWatches = projects()
      .filter((p) => only === undefined || p.id === only)
      .map((p) => watchProjectFiles(p, onChange, head));
  };
  arm();
  const config = watchConfig(projectsConfig, () => {
    arm();
    onChange();
  });
  return () => {
    config.dispose();
    for (const stop of fileWatches) stop();
  };
}

/** The registered projects' app family (`project.<id>` under `/projects`). */
export const projectAppFamily = Apps.AppFamily({
  id: PROJECT_APP_FAMILY,
  host: projectsApp,
  members: async () =>
    Promise.all(
      projects().map(async (p) =>
        memberOf(p, await readProjectManifest(p.path)),
      ),
    ),
  watch: (onChange) => watchProjects(onChange),
});

/** One project as its app shows it — see {@link projectView}. */
export async function readProjectView(id: string): Promise<ProjectView> {
  const project = findProject(getConfig(projectsConfig).projects, id);
  if (project === undefined) return { kind: "not-registered" };
  const [manifest, main] = await Promise.all([
    readProjectManifest(project.path),
    readMainHead(project.path),
  ]);
  const app = manifest.kind === "ok" ? (manifest.app ?? undefined) : undefined;
  const unknownIcon =
    app?.icon !== undefined && manifestIcon(app.icon) === undefined
      ? app.icon
      : undefined;
  return {
    kind: "project",
    id: project.id,
    name: memberOf(project, manifest).name,
    path: project.path,
    manifest,
    main,
    ...(unknownIcon !== undefined && { unknownIcon }),
    play:
      app === undefined
        ? { kind: "no-app" }
        : (await isFile(join(project.path, app.dir, PLAY_INDEX)))
          ? { kind: "ready", dir: app.dir }
          : { kind: "not-built", dir: app.dir },
  };
}

export const projectViewServed = serveValue(projectView, {
  source: "external",
  changes: "notified",
  loader: ({ project }) => readProjectView(project),
  whileSubscribed: ({ project }, notify) =>
    watchProjects(() => notify(), project),
});

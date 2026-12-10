import { join, sep } from "node:path";
import { getConfig } from "@plugins/config_v2/server";
import {
  findProject,
  projectsConfig,
} from "@plugins/conversations/plugins/workspace/core";
import { contentTypeForPath } from "@plugins/infra/plugins/endpoints/core";
import { realpath, stat } from "@plugins/packages/plugins/timed-fs/core";
import { readProjectManifest } from "@plugins/apps/plugins/projects/plugins/family/machine";

/**
 * Isolation for a page opened top-level: same-origin opener + every
 * subresource opted in (`require-corp` — the export's own files are
 * same-origin, and the content host stamps CORP same-origin on each), so
 * `crossOriginIsolated` holds and a threaded export gets SharedArrayBuffer.
 */
const ISOLATION_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
} as const;

function notFound(message: string): Response {
  return new Response(message, { status: 404 });
}

/** A param naming one visible file of the folder: no separator, no dotfile. */
function isFlatFileName(file: string): boolean {
  return (
    file.length > 0 &&
    !file.includes("/") &&
    !file.includes("\\") &&
    !file.includes("\0") &&
    !file.startsWith(".")
  );
}

/**
 * The file's real path when it really lies inside the export folder, or a
 * 404 response saying why not. Symlinks are followed and checked: the
 * folder's real path must be `<repository>/<dir>` itself (so an `app.dir`
 * that is a link elsewhere — the repository's root, its home — serves
 * nothing), and the file's must lie under it (so a committed
 * `build/web/key -> ~/.ssh/id_rsa` serves nothing).
 */
export async function resolveInside(
  root: string,
  dir: string,
  file: string,
): Promise<string | Response> {
  const label = `${dir}/${file}`;
  let realRoot: string;
  let realDir: string;
  let realFile: string;
  try {
    realRoot = await realpath(root);
    realDir = await realpath(join(root, dir));
    realFile = await realpath(join(root, dir, file));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return notFound(`${label} is not built`);
    }
    throw err;
  }
  if (realDir !== join(realRoot, dir)) {
    return notFound(`${dir} is a link out of the repository's own folders`);
  }
  if (!realFile.startsWith(realDir + sep)) {
    return notFound(`${label} resolves outside the export folder`);
  }
  return realFile;
}

/**
 * `GET /api/projects/:project/play/:file` — one file of the project's web
 * export, streamed, with an ETag (size + mtime) and `no-cache` (revalidated
 * on every load, so a rebuilt export is picked up), plus the isolation
 * headers. 404 for an unknown project, a project with no `app.dir`, a
 * malformed or missing file.
 */
export async function serveProjectPlayFile(
  req: Request,
  params: Record<string, string>,
): Promise<Response> {
  const { project: id, file } = params;
  if (id === undefined || file === undefined || !isFlatFileName(file)) {
    return notFound("no such file");
  }
  const project = findProject(getConfig(projectsConfig).projects, id);
  if (project === undefined) return notFound(`no project "${id}"`);
  // The checkout's manifest as it is now (not the family's watched value):
  // a request is answered from the files on disk.
  const manifest = await readProjectManifest(project.path);
  if (manifest.kind !== "ok" || manifest.app === null) {
    return notFound(
      manifest.kind === "invalid"
        ? manifest.reason
        : 'the project declares no app (.equin/project.json "app": { "dir" })',
    );
  }
  const exportDir = manifest.app;
  const resolved = await resolveInside(project.path, exportDir.dir, file);
  if (resolved instanceof Response) return resolved;
  const path = resolved;
  const info = await stat(path);
  if (!info.isFile()) return notFound(`${exportDir.dir}/${file} is not a file`);
  const etag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
  const headers = {
    ...ISOLATION_HEADERS,
    "content-type": contentTypeForPath(file),
    "cache-control": "no-cache",
    etag,
  };
  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(Bun.file(path), { headers });
}

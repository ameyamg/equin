import { join } from "node:path";
import { readFile, stat } from "@plugins/packages/plugins/timed-fs/core";
import { z } from "zod";
import { ProjectAppManifestSchema, type ProjectManifestRead } from "../../core";

/** Where a repository declares itself to equin (versioned with its code). */
export const PROJECT_MANIFEST = ".equin/project.json";

/**
 * The `app` block of a repository's manifest, read now. Only that block is
 * parsed: the rest of the file is the project runner's.
 */
export async function readProjectApp(
  root: string,
): Promise<ProjectManifestRead> {
  let text: string;
  try {
    text = await readFile(join(root, PROJECT_MANIFEST), "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // The folder gone or no longer a folder: nothing declared there now.
    if (code === "ENOENT" || code === "ENOTDIR") return { kind: "missing" };
    // Unreadable: this project's own error, shown on its page — never a
    // throw that would fail every project's read with it.
    if (code === "EACCES" || code === "EPERM" || code === "EISDIR") {
      return {
        kind: "invalid",
        reason: `${PROJECT_MANIFEST} cannot be read (${code})`,
      };
    }
    throw err;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    return {
      kind: "invalid",
      reason: `${PROJECT_MANIFEST} is not JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return { kind: "invalid", reason: `${PROJECT_MANIFEST} is not an object` };
  }
  const block = (json as Record<string, unknown>).app;
  if (block === undefined) return { kind: "no-app" };
  const parsed = ProjectAppManifestSchema.safeParse(block);
  return parsed.success
    ? { kind: "app", app: parsed.data }
    : {
        kind: "invalid",
        reason: `${PROJECT_MANIFEST} "app": ${z.prettifyError(parsed.error)}`,
      };
}

/** Whether a file exists (a regular file) at `path`. */
export async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw err;
  }
}

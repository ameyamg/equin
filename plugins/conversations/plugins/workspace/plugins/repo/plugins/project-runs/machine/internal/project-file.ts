import { join } from "node:path";
import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import {
  parseProjectFile,
  PROJECT_FILE,
  type ProjectManifest,
} from "../../core";

/** A checkout's project file, read and parsed — or why it cannot be. */
export type ProjectFileRead =
  | { kind: "ok"; manifest: ProjectManifest }
  | { kind: "missing" }
  | { kind: "invalid"; reason: string };

/** `<checkout>/.equin/project.json`, read and parsed (`parseProjectFile`, core). */
export async function readProjectFile(
  checkout: string,
): Promise<ProjectFileRead> {
  let text: string;
  try {
    text = await readFile(join(checkout, PROJECT_FILE), "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // The file, or the checkout's folder, gone: nothing declared there now.
    if (code === "ENOENT" || code === "ENOTDIR") return { kind: "missing" };
    // There but unreadable: this project's own error, said where the
    // manifest is read — never a throw failing every project's read with it.
    if (code === "EACCES" || code === "EPERM" || code === "EISDIR") {
      return {
        kind: "invalid",
        reason: `${PROJECT_FILE} cannot be read (${code})`,
      };
    }
    throw err;
  }
  return parseProjectFile(text);
}

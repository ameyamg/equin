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
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { kind: "missing" };
    }
    throw err;
  }
  return parseProjectFile(text);
}

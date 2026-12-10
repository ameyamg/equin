import { stat } from "@plugins/packages/plugins/timed-fs/core";
import { commandLine } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";
import { readProjectFile } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/machine";
import type { ProjectManifestRead } from "../../core";

/**
 * A repository's manifest as its app shows it, read now — through the
 * project runner's own reader (`readProjectFile`), so the app and the runner
 * can never disagree on what the file declares.
 */
export async function readProjectManifest(
  root: string,
): Promise<ProjectManifestRead> {
  const file = await readProjectFile(root);
  if (file.kind !== "ok") return file;
  return {
    kind: "ok",
    commands: Object.entries(file.manifest.commands).map(([name, cmd]) => ({
      name,
      line: commandLine(cmd),
      units: cmd.units,
      timeoutMinutes: cmd.timeoutMinutes,
    })),
    app: file.manifest.app,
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

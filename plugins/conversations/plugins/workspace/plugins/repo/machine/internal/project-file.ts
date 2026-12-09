import { join } from "node:path";
import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import { z } from "zod";

/**
 * Where a repository declares how equin lands work on it — versioned with
 * the code, so a change to the check lands (and is reviewed) like any other.
 */
export const PROJECT_FILE = ".equin/project.json";

/**
 * `.equin/project.json`: `check` is the shell command (run from the checkout's
 * root) that must pass before a change lands on `main` — its tests, type
 * check, lint, whatever the repository decides.
 */
export const ProjectFileSchema = z.object({
  check: z.string().min(1),
});
export type ProjectFile = z.infer<typeof ProjectFileSchema>;

/** A checkout's project file, read and parsed — or why it cannot be. */
export type ProjectFileRead =
  | { kind: "ok"; file: ProjectFile }
  | { kind: "missing" }
  | { kind: "invalid"; reason: string };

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
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    return {
      kind: "invalid",
      reason: `not JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  const parsed = ProjectFileSchema.safeParse(json);
  return parsed.success
    ? { kind: "ok", file: parsed.data }
    : { kind: "invalid", reason: z.prettifyError(parsed.error) };
}

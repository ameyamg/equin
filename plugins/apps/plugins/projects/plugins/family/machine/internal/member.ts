import { join } from "node:path";
import type { Project } from "@plugins/conversations/plugins/workspace/core";
import type { AppFamilyMember } from "@plugins/apps-core/core";
import { isSavedSymbolName } from "@plugins/ui/plugins/icons/plugins/saved-names/core";
import {
  symbol,
  type SymbolName,
  type SymbolRef,
} from "@plugins/ui/plugins/icons/core";
import { PLAY_ENTRY_FILE } from "@plugins/apps/plugins/projects/plugins/shell/core";
import type { ProjectManifestRead } from "../../core";
import { isFile } from "./manifest";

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
export function manifestIcon(name: string | undefined): SymbolRef | undefined {
  if (name === undefined) return undefined;
  const base = name.replaceAll("_", "-");
  return isSavedSymbolName(base)
    ? { kind: "symbol", name: base as unknown as SymbolName }
    : undefined;
}

/**
 * A project as its app — only once its manifest declares an `app` block: a
 * repository without one is a workspace for agents, listed nowhere apps are
 * (its page is Debug → Projects). Built (the export's `index.html` there),
 * picking it opens the game itself (`opensContent`, the family's
 * `contentPage`); not built, its tab — which says so and offers Build.
 */
export async function memberOf(
  project: Project,
  manifest: ProjectManifestRead,
): Promise<AppFamilyMember | undefined> {
  const app = manifest.kind === "ok" ? manifest.app : null;
  if (app === null) return undefined;
  const built = await isFile(join(project.path, app.dir, PLAY_ENTRY_FILE));
  return {
    key: project.id,
    name: app.name ?? project.name,
    icon: manifestIcon(app.icon) ?? DEFAULT_PROJECT_ICON,
    ...(built && { opensContent: true as const }),
  };
}

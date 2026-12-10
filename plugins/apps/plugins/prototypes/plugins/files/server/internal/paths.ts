import { prototypesFiles } from "@plugins/apps/plugins/prototypes/server";
import { relPath } from "@plugins/infra/plugins/paths/plugins/data-files/core";
import { protoIdKind } from "../../core";

/** A prototype folder exists under this id (a minted `proto-…` name). */
export async function prototypeExists(name: string): Promise<boolean> {
  if (!protoIdKind.is(name)) return false;
  const stat = await prototypesFiles.stat(relPath(name));
  return stat.kind === "found" && stat.entry.kind === "dir";
}

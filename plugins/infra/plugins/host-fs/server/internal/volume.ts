import { statfs } from "node:fs/promises";
import {
  lstat,
  readdir,
  readlink,
} from "@plugins/packages/plugins/timed-fs/core";
import { join } from "node:path";
import { spawnExpectOk } from "@plugins/infra/plugins/spawn/core";
import type { HostFsVolumeResult } from "../../shared/results";
import { classifyFsError } from "./path";
import type { UserPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";

const VOLUMES_DIR = "/Volumes";

/**
 * The display name of the volume holding `path`. macOS mounts every volume
 * but the boot one at `/Volumes/<name>`; the boot volume (where `/`, and
 * through its firmlinks `/Users`, live) appears there as a symlink to `/`,
 * whose name is the one the Finder shows ("Macintosh HD"). Off macOS, or with
 * no such link, the boot volume is named `/`.
 */
async function volumeName(path: UserPath): Promise<string> {
  const under = path.startsWith(`${VOLUMES_DIR}/`)
    ? path.slice(VOLUMES_DIR.length + 1)
    : "";
  if (under !== "") return under.split("/")[0]!;
  return (await bootVolumeName()) ?? "/";
}

async function bootVolumeName(): Promise<string | undefined> {
  let names: string[];
  try {
    names = await readdir(VOLUMES_DIR);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined; // not macOS
    throw err;
  }
  for (const name of names) {
    const entry = join(VOLUMES_DIR, name);
    if (
      (await lstat(entry)).isSymbolicLink() &&
      (await readlink(entry)) === "/"
    )
      return name;
  }
  return undefined;
}

/** The storage of the volume holding the absolute path `path`. */
export async function hostVolume(path: UserPath): Promise<HostFsVolumeResult> {
  try {
    const fs = await statfs(path);
    return {
      kind: "ok",
      path,
      name: await volumeName(path),
      total: fs.blocks * fs.bsize,
      free: fs.bavail * fs.bsize,
    };
  } catch (err) {
    return { kind: classifyFsError(err), path };
  }
}

/** A volume mounted under `/Volumes`, as `mount(8)` lists it. */
export interface MountedVolume {
  name: string;
  path: string;
}

// `<device> on <mount point> (<fs>, <option>, …)` — the mount point may hold
// spaces (and " on "), so it is the text between the first " on /" and the
// last " (".
const MOUNT_LINE = /^.+? on (\/.*) \(([^()]*)\)$/;

/**
 * The volumes in `mount(8)`'s output the Finder would list: mounted directly
 * under `/Volumes`, not `nobrowse` (Recovery, Preboot and the like), sorted by
 * name. The boot volume is never among them — it is mounted at `/`, and
 * `/Volumes` holds only a symlink to it.
 */
export function parseMountedVolumes(output: string): MountedVolume[] {
  const volumes: MountedVolume[] = [];
  for (const line of output.split("\n")) {
    const match = MOUNT_LINE.exec(line);
    if (match === null) continue;
    const path = match[1]!;
    const options = match[2]!.split(",").map((o) => o.trim());
    if (options.includes("nobrowse")) continue;
    if (!path.startsWith(`${VOLUMES_DIR}/`)) continue;
    const name = path.slice(VOLUMES_DIR.length + 1);
    if (name === "" || name.includes("/")) continue;
    volumes.push({ name, path });
  }
  return volumes.sort((a, b) => a.name.localeCompare(b.name));
}

const MOUNT_BIN = "/sbin/mount";
const MOUNT_TIMEOUT_MS = 5_000;

/**
 * The browsable volumes mounted under `/Volumes` ({@link parseMountedVolumes}),
 * read from `mount(8)`: node's statfs does not expose the mount flags, so the
 * `nobrowse` one is only readable there. Off macOS there is no `/Volumes`
 * and so none.
 */
export async function listHostVolumes(): Promise<MountedVolume[]> {
  if (process.platform !== "darwin") return [];
  const run = await spawnExpectOk([MOUNT_BIN], { timeoutMs: MOUNT_TIMEOUT_MS });
  return parseMountedVolumes(run.stdout);
}

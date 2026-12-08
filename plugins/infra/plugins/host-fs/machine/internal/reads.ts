import { serveValue } from "@plugins/network/plugins/live/machine";
import {
  computerVolume,
  computerVolumes,
  type FileVolume,
  type MountedVolumes,
} from "@plugins/infra/plugins/paths/plugins/file-systems/core";
import { hostVolume, listHostVolumes } from "../../server/internal/volume";
import { asUserPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { watchHostDir } from "./watch-dir";
import { refusalFor, resolveOrRefuse } from "./refuse";

/** The storage of a volume, measured whenever a reader asks. */
export const computerVolumeServed = serveValue(computerVolume, {
  source: "external",
  changes: {
    snapshot: {
      reason:
        "free space moves with every write anywhere on the volume, which nothing signals; measured on mount and on Refresh",
    },
  },
  loader: async ({ path }): Promise<FileVolume> => {
    const volume = await hostVolume(
      resolveOrRefuse(computerVolume.refuse, path),
    );
    if (volume.kind !== "ok") throw refusalFor(computerVolume.refuse, volume);
    return {
      path: volume.path,
      name: volume.name,
      total: volume.total,
      free: volume.free,
    };
  },
});

const VOLUMES_DIR = asUserPath("/Volumes");

/**
 * The mounted volumes, pushed from a watch of `/Volumes`: macOS creates a
 * volume's mount point there as it mounts and removes it as it unmounts.
 */
export const computerVolumesServed = serveValue(computerVolumes, {
  source: "external",
  changes: "notified",
  throttleMs: 1_000,
  loader: async (): Promise<MountedVolumes> => ({
    volumes: await listHostVolumes(),
  }),
  whileSubscribed: async (_params, notify) =>
    watchHostDir(VOLUMES_DIR, () => notify()),
});

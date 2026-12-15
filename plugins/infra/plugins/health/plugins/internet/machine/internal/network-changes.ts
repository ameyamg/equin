import { NOTIFYUTIL } from "@plugins/infra/plugins/paths/server";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import { spawnExpectOk } from "@plugins/infra/plugins/spawn/core";
import { noteNetworkChange } from "../../server";

/**
 * A command that blocks until the OS reports the next network change, then
 * exits — a bounded child per change, so no child stdio is ever streamed.
 *
 * - macOS: configd's `com.apple.system.config.network_change` notification
 *   (posted on every interface, address, route or DNS change: the wifi off
 *   or back, a cable, a VPN), waited for once by `notifyutil -1`.
 * - Linux: the first line `ip monitor route` prints. `ip` never exits on its
 *   own, so it runs in the background of a subshell and `head` ends the
 *   command at the first route change; the `ip` left behind dies of SIGPIPE
 *   at the next change (at most one lingers). No line at all (`ip` missing,
 *   or it could not listen) exits 1: a failed wait, never a change.
 * - Elsewhere (or a macOS without `notifyutil`): none — the outage then
 *   ends only by a re-probe or a call that gets through.
 */
export function networkChangeWaitArgv(
  platform: NodeJS.Platform,
): string[] | null {
  if (platform === "darwin")
    return NOTIFYUTIL === null
      ? null
      : [NOTIFYUTIL, "-1", "com.apple.system.config.network_change"];
  if (platform === "linux")
    return [
      "/bin/sh",
      "-c",
      'line=$( (ip monitor route &) | head -n 1 ); [ -n "$line" ]',
    ];
  return null;
}

let stop: AbortController | null = null;

/**
 * Wait for network changes for as long as the backend runs, telling the
 * internet monitor of each (which probes). A wait that fails (the command
 * missing, a bad exit) ends the watch loudly: never a silent retry loop.
 */
export function startNetworkChangeWatch(): void {
  const argv = networkChangeWaitArgv(process.platform);
  if (argv === null || stop !== null) return;
  const controller = new AbortController();
  stop = controller;
  void runTracked(
    "internet:network-change-watch",
    async () => {
      for (;;) {
        try {
          // The child's run is how long the network stayed quiet: an
          // event wait, never a slow op.
          await spawnExpectOk(argv, {
            signal: controller.signal,
            wait: { layer: "internet:network-change", for: "event" },
          });
        } catch (err) {
          if (controller.signal.aborted) return;
          throw err;
        }
        noteNetworkChange();
      }
    },
    {
      outlivesBootHook:
        "waits for network changes for as long as the backend runs, one bounded child per change",
    },
  );
}

export function stopNetworkChangeWatch(): void {
  stop?.abort();
  stop = null;
}

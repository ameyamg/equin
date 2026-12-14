import type { LoginServiceId } from "../../core";
import { exists } from "@plugins/packages/plugins/timed-fs/core";
import { launchdManager } from "./launchd";
import type { LoginService, LoginServiceManager } from "./login-service";
import { serviceManagerKind } from "./manager-kind";
import { systemdManager } from "./systemd";

/**
 * The service manager this host has, or null when there is none (a container
 * or WSL with no systemd user manager running, an unsupported OS —
 * `serviceManagerKind`): `start` then spawns the gateway detached, which does
 * not survive a reboot, and registers no other service.
 */
export async function loginServiceManager(): Promise<LoginServiceManager | null> {
  const kind = await serviceManagerKind({
    platform: process.platform,
    uid: process.getuid?.() ?? -1,
    exists,
  });
  switch (kind.kind) {
    case "launchd":
      return launchdManager;
    case "systemd":
      return systemdManager;
    case "none":
      return null;
  }
}

/** The service `id` under this host's manager (bound), or null when it has none. */
export async function loginService(
  id: LoginServiceId,
): Promise<LoginService | null> {
  const manager = await loginServiceManager();
  return manager === null ? null : manager.service(id);
}

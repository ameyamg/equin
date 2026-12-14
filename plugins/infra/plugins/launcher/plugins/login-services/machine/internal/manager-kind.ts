import { probeUserScopeHost } from "@plugins/packages/plugins/systemd-scope/core";

/**
 * Which service manager a host has: launchd on macOS, systemd where Linux
 * runs a systemd USER manager for this uid, none anywhere else.
 *
 * systemd is judged by its user manager's socket (`probeUserScopeHost`, the one
 * test `packages/systemd-scope` uses for its scopes), never by `systemctl`
 * on PATH: a container, or WSL with systemd off, ships `systemctl` with no
 * manager running, and every `systemctl --user` / `loginctl` call then failed
 * with "Failed to connect to bus" instead of `start` falling back to its
 * detached gateway spawn.
 */
export type ServiceManagerKind =
  { kind: "launchd" } | { kind: "systemd" } | { kind: "none"; why: string };

export async function serviceManagerKind(i: {
  platform: string;
  uid: number;
  /** Does a path exist (the caller's fs). */
  exists: (path: string) => Promise<boolean>;
}): Promise<ServiceManagerKind> {
  if (i.platform === "darwin") return { kind: "launchd" };
  const host = await probeUserScopeHost(i);
  return host.kind === "systemd" ? { kind: "systemd" } : host;
}

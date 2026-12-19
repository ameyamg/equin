/**
 * A machine enrolled for box access (`./equin box enroll`) holds no deploy key
 * by design: its page offers no SSH key section (Generate key, paste / import,
 * Verify connection). box-access's Box access section takes its place.
 */
import { describe, expect, it } from "vitest";
import type { Server } from "@plugins/apps/plugins/deploy/plugins/servers/web";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import sshSetup from "..";

const base: Server = {
  id: deployServerIdKind.mint(),
  name: "ms-a2",
  host: "192.168.1.49",
  port: 22,
  sshUser: "epot",
  consoleUrl: null,
  boxEnrolledAt: null,
  createdAt: new Date("2026-12-19T10:31:36Z"),
  updatedAt: new Date("2026-12-19T10:31:36Z"),
  sshKey: null,
};

function available(server: Server): boolean {
  const section = sshSetup.contributions.find((c) => c.id === "ssh-setup");
  if (!section) throw new Error("no ssh-setup section");
  return (section.useAvailable as (p: { server: Server }) => boolean)({
    server,
  });
}

describe("the SSH key section", () => {
  it("is not offered for an enrolled server", () => {
    expect(
      available({ ...base, boxEnrolledAt: new Date("2026-12-19T10:31:36Z") }),
    ).toBe(false);
  });

  it("is offered for any other server", () => {
    expect(available(base)).toBe(true);
  });
});

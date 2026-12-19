/**
 * Check now dials with the deploy key, which a machine enrolled for box
 * access (`./equin box enroll`) holds none of by design: its header draws no
 * Check now (the endpoint refuses it too).
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { Server } from "@plugins/apps/plugins/deploy/plugins/servers/web";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import { CheckNowAction } from "../components/server-header-parts";

afterEach(cleanup);

const enrolled: Server = {
  id: deployServerIdKind.mint(),
  name: "ms-a2",
  host: "192.168.1.49",
  port: 22,
  sshUser: "epot",
  consoleUrl: null,
  boxEnrolledAt: new Date("2026-12-19T10:31:36Z"),
  createdAt: new Date("2026-12-19T10:31:36Z"),
  updatedAt: new Date("2026-12-19T10:31:36Z"),
  sshKey: null,
};

describe("Check now", () => {
  it("is not drawn for an enrolled server", () => {
    const { container } = render(<CheckNowAction server={enrolled} />);
    expect(container.textContent).toBe("");
  });
});

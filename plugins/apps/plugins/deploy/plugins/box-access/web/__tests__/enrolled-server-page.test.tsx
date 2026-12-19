/**
 * An enrolled server's page (`./equin box enroll`) offers no deploy-key flow:
 * the SSH key section (Generate key, paste / import, Verify connection) and
 * (health's own test: the header's Check now) are gated off, and the Box access section takes their
 * place, saying how the machine is reached and how to re-enroll it. A server
 * that is not enrolled keeps the key flow and gets no Box access section.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { Contribution } from "@plugins/framework/plugins/web-sdk/core";
import type { Server } from "@plugins/apps/plugins/deploy/plugins/servers/web";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import boxAccess from "..";
import { EnrolledAccessSection } from "../components/enrolled-access-section";

afterEach(cleanup);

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
const enrolled: Server = {
  ...base,
  boxEnrolledAt: new Date("2026-12-19T10:31:36Z"),
};

function gate(contributions: readonly Contribution[], id: string) {
  const section = contributions.find((c) => c.id === id);
  if (!section) throw new Error(`no section "${id}"`);
  return section.useAvailable as (props: { server: Server }) => boolean;
}

describe("the server page of a machine enrolled for box access", () => {
  it("shows Box access (ssh-setup's own test: no SSH key section)", () => {
    expect(
      gate(boxAccess.contributions, "box-access")({ server: enrolled }),
    ).toBe(true);
  });

  it("is absent for a server that is not enrolled", () => {
    expect(gate(boxAccess.contributions, "box-access")({ server: base })).toBe(
      false,
    );
  });

  it("says how it is reached and how to re-enroll, with no key to generate", () => {
    render(<EnrolledAccessSection server={enrolled} />);
    expect(
      screen.getByText("./equin box enroll ms-a2 --user epot"),
    ).toBeTruthy();
    expect(
      screen.getByText("./equin box run --server ms-a2 '<command>'"),
    ).toBeTruthy();
    expect(screen.queryByText(/generate key/i)).toBeNull();
    expect(screen.getByText(/holds no deploy key/)).toBeTruthy();
  });
});

import { describe, expect, test } from "bun:test";
import type {
  Deployment,
  DeployRun,
} from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { maintenanceView } from "./maintenance";

const site = (id: string, serverId: string, createdAt: string) =>
  ({
    id,
    serverId,
    compositionId: id,
    hostnames: [],
    createdAt: new Date(createdAt),
  }) as unknown as Deployment;

const run = (over: Partial<DeployRun>): DeployRun => ({
  id: "drun-1",
  deploymentId: "a",
  serverId: "srv",
  compositionId: "a",
  verb: "maintain",
  phase: null,
  release: null,
  commitSha: null,
  commitSubject: null,
  status: "succeeded",
  startedAt: "2026-12-08T10:00:00.000Z",
  finishedAt: "2026-12-08T10:05:00.000Z",
  exitCode: 0,
  message: null,
  remedy: null,
  dial: null,
  approvalSections: [],
  ...over,
});

describe("maintenanceView", () => {
  test("runs on the server's oldest site and shows its newest maintenance", () => {
    const v = maintenanceView(
      "srv",
      [site("b", "srv", "2026-02-01"), site("a", "srv", "2026-01-01")],
      {
        a: run({ id: "drun-old", startedAt: "2026-12-01T00:00:00.000Z" }),
        b: run({ id: "drun-new", deploymentId: "b" }),
        other: run({ id: "drun-x", serverId: "elsewhere" }),
      },
    );
    expect(v.site?.id).toBe("a");
    expect(v.last?.id).toBe("drun-new");
    expect(v.blocked).toBeNull();
  });

  test("a deploy of a site is not a maintenance", () => {
    const v = maintenanceView("srv", [site("a", "srv", "2026-01-01")], {
      a: run({ verb: "update" }),
    });
    expect(v.last).toBeNull();
  });

  test("blocked while any run holds the server, and with no site", () => {
    expect(
      maintenanceView("srv", [site("a", "srv", "2026-01-01")], {
        a: run({ verb: "update", status: "running" }),
      }).blocked,
    ).toContain('The update of "a" is running');
    expect(maintenanceView("srv", [], {}).blocked).toContain("No site");
  });
});

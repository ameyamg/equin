import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { LinkState } from "@plugins/apps/plugins/deploy/plugins/box-link/core";
import type { SiteHealth } from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link/core";
import {
  DeployingProgress,
  SiteDeployActionExhibit,
} from "../components/site-live";

afterEach(cleanup);

const T = Date.parse("2026-12-08T17:29:22Z");

function site(state: LinkState, running: boolean): SiteHealth {
  return {
    deploymentId: "dpl-1",
    compositionId: "website",
    hostname: "equin.ai",
    link: {
      kind: "linked",
      link: {
        deploymentId: "dpl-1",
        state,
        since: T,
        lastHeardAt: T,
        lastBeat: null,
        lastError: null,
        hello: null,
      },
    },
    run: {
      id: "drun-1",
      verb: "update",
      phase: "build",
      status: running ? "running" : "failed",
      startedAt: new Date(T).toISOString(),
      finishedAt: running ? null : new Date(T).toISOString(),
      message: running ? null : "converge failed",
      dial: null,
    },
    release: {
      kind: "known",
      sha: "4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f",
      subject: "s",
      behindMain: 3,
      mainSha: "9f1c2d3e4b5a69788796a5b4c3d2e1f0a9b8c7d6",
      shippedAt: new Date(T - 3600_000).toISOString(),
    },
    publicPath: { kind: "ok", since: T },
  };
}

// drun-1796750962-i6lise: the Retry deploy button vanished and nothing showed
// the deploy running, because the link was refused.
const LINK_STATES: LinkState[] = [
  { kind: "refused", reason: "auth" },
  { kind: "refused", reason: "host-key-mismatch" },
  { kind: "down" },
  { kind: "unreachable", sshKind: null, dial: null },
  { kind: "outdated", reason: "route-missing" },
  { kind: "connecting" },
  { kind: "live" },
];

describe("the site row while a deploy runs", () => {
  it.each(LINK_STATES.map((s) => [s.kind, s] as const))(
    "shows the deploy's progress, not the Deploy button, with the link %s",
    (_kind, state) => {
      const s = site(state, true);
      render(
        <>
          <DeployingProgress deploymentId="dpl-1" site={s} />
          <SiteDeployActionExhibit
            deploymentId="dpl-1"
            site={s}
            state="deploying"
          />
        </>,
      );
      expect(screen.getByRole("progressbar")).toBeTruthy();
      expect(screen.getByText("Build")).toBeTruthy();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );

  it("shows no progress once the run is over, and offers Retry deploy", () => {
    const s = site({ kind: "refused", reason: "auth" }, false);
    render(
      <>
        <DeployingProgress deploymentId="dpl-1" site={s} />
        <SiteDeployActionExhibit deploymentId="dpl-1" site={s} state="failed" />
      </>,
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("button", { name: /Retry deploy/ })).toBeTruthy();
  });
});

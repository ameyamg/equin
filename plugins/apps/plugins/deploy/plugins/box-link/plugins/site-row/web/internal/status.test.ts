import { ownFailure } from "@plugins/shell/plugins/health-report/web";
import { describe, expect, it } from "bun:test";
import { INTERNET_CAUSE } from "@plugins/infra/plugins/health/plugins/internet/core";
import type { LinkState } from "@plugins/apps/plugins/deploy/plugins/box-link/core";
import type { SiteHealth } from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link/core";

type RunStatus = NonNullable<SiteHealth["run"]>["status"];
import {
  siteAlert,
  siteFreshness,
  siteRunInFlight,
  siteStatus,
  siteTitle,
} from "./status";
import {
  createDateFormatter,
  DEFAULT_DATE_FORMAT_PREFS,
} from "@plugins/fields/plugins/date/plugins/format/core/testing";

const fmt = createDateFormatter(DEFAULT_DATE_FORMAT_PREFS);

const T = Date.parse("2026-11-19T18:00:00Z");

function site(
  state: LinkState | "main-only",
  {
    run = null,
    dial = null,
    behind = 0,
    publicPath = { kind: "ok", since: T },
  }: {
    run?: RunStatus | null;
    dial?: NonNullable<SiteHealth["run"]>["dial"];
    behind?: number;
    publicPath?: SiteHealth["publicPath"];
  } = {},
): SiteHealth {
  return {
    deploymentId: "dpl-1",
    compositionId: "website",
    hostname: "equin.ai",
    link:
      state === "main-only"
        ? { kind: "main-only" }
        : {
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
    run:
      run === null
        ? null
        : {
            id: "drun-1",
            verb: "update",
            phase: "ship",
            status: run,
            startedAt: new Date(T).toISOString(),
            finishedAt: run === "running" ? null : new Date(T).toISOString(),
            message: run === "failed" ? "health check failed" : null,
            dial,
          },
    release: {
      kind: "known",
      sha: "abcdef0123456789",
      subject: "s",
      behindMain: behind,
      mainSha: "f".repeat(40),
      shippedAt: new Date(Date.now() - 11 * 3600_000).toISOString(),
    },
    publicPath,
  };
}

const LIVE: LinkState = { kind: "live" };

describe("siteStatus", () => {
  it("is ok while live and up to date", () => {
    expect(siteStatus(site(LIVE), fmt)).toEqual({
      state: "ok",
      summary: "Up to date · deployed 11h ago",
    });
  });

  it("is ok, naming the commits, while behind main", () => {
    const s = siteStatus(site(LIVE, { behind: 142 }), fmt);
    expect(s.state).toBe("ok");
    expect(s.summary).toBe("142 commits behind main · deployed 11h ago");
  });

  it("is info and transitioning while deploying", () => {
    const s = siteStatus(site(LIVE, { run: "running" }), fmt);
    expect(s).toMatchObject({ state: "info", transitioning: true });
  });

  it("reads a restart or update in flight as such, even while down", () => {
    const down = site({ kind: "down" }, { run: "running" });
    const restarting: SiteHealth = {
      ...down,
      run:
        down.run === null
          ? null
          : { ...down.run, verb: "restart", phase: null },
    };
    expect(siteStatus(restarting, fmt)).toEqual({
      state: "info",
      transitioning: true,
      summary: `Restarting · since ${fmt.time(T)}`,
    });
    // An update in flight reads as deploying too (the box restarts as it
    // ships); the outage is said once the run is over.
    expect(siteStatus(down, fmt).state).toBe("info");
  });

  it("a deploy that failed because its ssh never reached the box is caused by the internet", () => {
    const dial = {
      kind: "unreachable",
      host: "box.example",
      code: "ENOTFOUND",
      at: T,
    } as const;
    expect(siteStatus(site(LIVE, { run: "failed", dial }), fmt)).toMatchObject({
      state: "attention",
      summary: "Deploy failed",
      causedBy: { cause: INTERNET_CAUSE, at: T },
    });
  });

  it("needs attention after a failed deploy, or a release too old", () => {
    expect(siteStatus(site(LIVE, { run: "failed" }), fmt)).toMatchObject({
      state: "attention",
      causedBy: ownFailure,
    });
    expect(
      siteStatus(site({ kind: "outdated", reason: "route-missing" }), fmt)
        .state,
    ).toBe("attention");
  });

  it("needs attention, transitioning, while reconnecting", () => {
    const s = siteStatus(
      site({
        kind: "reconnecting",
        cause: "slept",
        graceUntil: T + 60_000,
        then: "down",
        sshKind: null,
        dial: null,
      }),
      fmt,
    );
    expect(s).toMatchObject({ state: "attention", transitioning: true });
  });

  it("is critical while down, unreachable or refused, with no run in flight", () => {
    for (const state of [
      { kind: "down" },
      { kind: "unreachable", sshKind: null, dial: null },
      { kind: "refused", reason: "forwarding-refused" },
    ] satisfies LinkState[]) {
      for (const run of [null, "failed", "succeeded"] as const) {
        expect(siteStatus(site(state, { run }), fmt).state).toBe("critical");
      }
    }
  });

  it("reads a dial that never reached the box as caused by the internet", () => {
    const dial = {
      kind: "unreachable",
      host: "box.example.com",
      code: "ENOTFOUND",
      at: T - 5_000,
    } as const;
    expect(
      siteStatus(site({ kind: "unreachable", sshKind: "dns", dial }), fmt),
    ).toMatchObject({
      state: "critical",
      causedBy: { cause: "internet", at: T - 5_000 },
    });
    expect(
      siteStatus(
        site({
          kind: "reconnecting",
          cause: "network",
          graceUntil: T + 60_000,
          then: "unreachable",
          sshKind: "unreachable",
          dial,
        }),
        fmt,
      ),
    ).toMatchObject({
      state: "attention",
      transitioning: true,
      causedBy: { cause: "internet", at: T - 5_000 },
    });
    // A transport failure that may have reached the box stays the row's own.
    expect(
      siteStatus(
        site({ kind: "unreachable", sshKind: "timeout", dial: null }),
        fmt,
      ),
    ).toHaveProperty("causedBy", ownFailure);
  });

  // drun-1796750962-i6lise: a Retry deploy on equin.ai read as a red
  // "Can't connect" row the whole time it ran.
  it("reads a deploy in flight as deploying — blue — whatever the link says", () => {
    for (const state of [
      { kind: "refused", reason: "auth" },
      { kind: "refused", reason: "host-key-mismatch" },
      { kind: "down" },
      { kind: "unreachable", sshKind: null, dial: null },
      { kind: "outdated", reason: "route-missing" },
      { kind: "connecting" },
      {
        kind: "reconnecting",
        cause: "network",
        graceUntil: T + 60_000,
        then: "down",
        sshKind: null,
        dial: null,
      },
      LIVE,
    ] satisfies LinkState[]) {
      const s = site(state, { run: "running" });
      expect(siteRunInFlight(s)).not.toBeNull();
      expect(siteStatus(s, fmt)).toMatchObject({
        state: "info",
        transitioning: true,
        summary: expect.stringMatching(/^Deploying · since /),
      });
    }
  });

  it("is not known yet while connecting", () => {
    expect(siteStatus(site({ kind: "connecting" }), fmt)).toEqual({
      state: "unknown",
    });
  });

  it("words a real box seen from a worktree like a linked one", () => {
    expect(siteStatus(site("main-only"), fmt).summary).toBe(
      "Up to date · deployed 11h ago",
    );
  });
});

describe("siteFreshness / siteAlert / siteTitle", () => {
  it("dims only a linked site whose link is not live", () => {
    expect(siteFreshness(site(LIVE))).toEqual({ kind: "live" });
    expect(siteFreshness(site({ kind: "down" }))).toEqual({
      kind: "stale",
      lastHeardAt: T,
    });
    expect(siteFreshness(site("main-only"))).toEqual({ kind: "elsewhere" });
  });

  it("alerts on a lost link before a failed run, and not on a healthy site", () => {
    expect(siteAlert(site(LIVE), fmt)).toBeNull();
    expect(siteAlert(site({ kind: "down" }), fmt)?.tone).toBe("critical");
    expect(siteAlert(site(LIVE, { run: "failed" }), fmt)?.lead).toBe(
      "health check failed",
    );
  });

  it("names a site by its hostname, else its composition", () => {
    expect(siteTitle(site(LIVE))).toBe("equin.ai");
    expect(siteTitle({ ...site(LIVE), hostname: null })).toBe("website");
  });
});

describe("siteAlert on a refused link", () => {
  it("says why and what to do: deploy the site once", () => {
    expect(
      siteAlert(site({ kind: "refused", reason: "forwarding-refused" }), fmt),
    ).toEqual({
      tone: "critical",
      lead: "Can't connect: the server does not let the link reach this site yet",
      rest: "deploy the site once (that permits its port for the link)",
    });
  });

  it("says nothing of a refusal the running deploy fixes, and keeps one it does not", () => {
    expect(
      siteAlert(
        site({ kind: "refused", reason: "auth" }, { run: "running" }),
        fmt,
      ),
    ).toBeNull();
    expect(
      siteAlert(
        site(
          { kind: "refused", reason: "host-key-mismatch" },
          { run: "running" },
        ),
        fmt,
      )?.tone,
    ).toBe("critical");
  });
});

describe("the public path", () => {
  const failing = (misses: number): SiteHealth["publicPath"] => ({
    kind: "failing",
    since: T,
    lastAt: T,
    misses,
    failure: { kind: "edge", status: 522 },
    probes: misses,
    kinds: [{ kind: "edge", status: 522 }],
    linkStates: ["live"],
  });

  it("is attention, transitioning, below the threshold", () => {
    expect(
      siteStatus(site(LIVE, { publicPath: failing(1) }), fmt),
    ).toMatchObject({
      state: "attention",
      transitioning: true,
    });
    expect(
      siteAlert(site(LIVE, { publicPath: failing(1) }), fmt),
    ).toMatchObject({
      tone: "warning",
      lead: "Public site: Cloudflare can't reach the server (522)",
    });
  });

  it("is critical from the threshold, and says where it broke", () => {
    const s = site(LIVE, { publicPath: failing(3) });
    expect(siteStatus(s, fmt).state).toBe("critical");
    expect(siteStatus(s, fmt).summary).toStartWith("Public site down since");
    expect(siteAlert(s, fmt)?.tone).toBe("critical");
  });

  it("yields to the link's own state: a box that does not answer reads as that", () => {
    const s = site({ kind: "down" }, { publicPath: failing(5) });
    expect(siteStatus(s, fmt).summary).toStartWith("Not answering since");
    expect(siteAlert(s, fmt)?.lead).toBe(
      "The server answers SSH, but equin is not running on it",
    );
  });

  it("yields to a deploy in progress", () => {
    const s = site(LIVE, { run: "running", publicPath: failing(5) });
    expect(siteStatus(s, fmt).state).toBe("info");
    expect(siteAlert(s, fmt)).toBeNull();
  });

  it("says nothing of an uncounted miss, or while the link is not live", () => {
    expect(siteStatus(site(LIVE, { publicPath: failing(0) }), fmt).state).toBe(
      "ok",
    );
    expect(siteAlert(site(LIVE, { publicPath: failing(0) }), fmt)).toBeNull();
    const connecting = site({ kind: "connecting" }, { publicPath: failing(5) });
    expect(siteStatus(connecting, fmt).state).toBe("unknown");
    expect(siteAlert(connecting, fmt)).toBeNull();
  });

  it("is ok while ok, pending or unwatched", () => {
    for (const publicPath of [
      { kind: "pending" },
      { kind: "unwatched" },
    ] as const) {
      expect(siteStatus(site(LIVE, { publicPath }), fmt).state).toBe("ok");
    }
  });
});

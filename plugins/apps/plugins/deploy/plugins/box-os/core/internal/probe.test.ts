import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BoxOsProbeParseError, parseBoxOsProbe } from "./probe";
import { boxOsProblems, nextSince } from "./verdict";
import { boxOsRemedy, type BoxOsReportPayload } from "./report";

// The probe's real answer from the public server (Ubuntu 24.04, 2026-12-08):
// booted 2026-07-31, a reboot asked for since 2026-08-08 (8 kernels, libc), 74 upgradable (7
// from noble-security), Caddy 2.11.4 with 2.11.9 out.
const PUBLIC_SERVER = readFileSync(
  join(import.meta.dir, "probe.public-server-2026-12-08.txt"),
  "utf8",
);
const DAY = 24 * 60 * 60 * 1000;

describe("parseBoxOsProbe", () => {
  const facts = parseBoxOsProbe(PUBLIC_SERVER);

  test("reads the release, kernel and boot", () => {
    expect(facts.os).toEqual({
      id: "ubuntu",
      versionId: "24.04",
      prettyName: "Ubuntu 24.04.4 LTS",
      codename: "noble",
    });
    expect(facts.kernel).toBe("6.8.0-136-generic");
    expect(facts.bootedAt).toBe(1785509436_000);
  });

  test("dates the pending reboot by the file's birth", () => {
    expect(facts.reboot?.since).toBe(1786172001_000);
    expect(facts.reboot?.packageCount).toBe(10);
    expect(facts.reboot?.packages).toContain("libc6");
  });

  test("counts security updates apart from the rest", () => {
    expect(facts.updates).toMatchObject({
      kind: "read",
      securityCount: 7,
      otherCount: 67,
    });
  });

  test("reads Caddy and the support table", () => {
    expect(facts.caddy).toEqual({
      kind: "installed",
      installed: "2.11.4",
      candidate: "2.11.9",
    });
    expect(facts.support).toEqual({
      kind: "known",
      endsOn: "2029-05-31",
      release: "24.04 LTS",
    });
    expect(facts.listsUpdatedAt).not.toBeNull();
  });

  test("an answer cut short is an error, never a partial read", () => {
    expect(() =>
      parseBoxOsProbe(PUBLIC_SERVER.split("@@box-os caddy")[0]!),
    ).toThrow(BoxOsProbeParseError);
  });

  test("an apt that does not list is unreadable, never zero updates", () => {
    const noApt = PUBLIC_SERVER.replace(
      /@@box-os upgradable\n[\s\S]*?@@box-os caddy/,
      "@@box-os upgradable\n@@rc 127\n\n@@box-os caddy",
    );
    expect(parseBoxOsProbe(noApt).updates).toEqual({
      kind: "unreadable",
      detail: "apt list exited 127",
    });
    const failedAfterListing = PUBLIC_SERVER.replace("@@rc 0", "@@rc 100");
    expect(parseBoxOsProbe(failedAfterListing).updates.kind).toBe("unreadable");
  });

  test("reads the reboot window's timer; an answer from before it was read says so", () => {
    // That probe predates the window section.
    expect(facts.rebootWindow).toEqual({ kind: "not-read" });
    // The box's answer at 18:20 UTC, once converge had installed the timer.
    const installed = PUBLIC_SERVER.replace(
      "@@box-os distro-info",
      "@@box-os reboot-window\nLoadState=loaded\nActiveState=active\nNextElapseUSecRealtime=1797130800\nExecMainStartTimestamp=\n\n@@box-os distro-info",
    );
    expect(parseBoxOsProbe(installed).rebootWindow).toEqual({
      kind: "installed",
      scheduled: true,
      nextAt: 1797130800_000,
      lastRanAt: null,
    });
    const absent = PUBLIC_SERVER.replace(
      "@@box-os distro-info",
      "@@box-os reboot-window\nLoadState=not-found\nActiveState=inactive\nNextElapseUSecRealtime=\nExecMainStartTimestamp=\n\n@@box-os distro-info",
    );
    expect(parseBoxOsProbe(absent).rebootWindow).toEqual({ kind: "absent" });
    const silent = PUBLIC_SERVER.replace(
      "@@box-os distro-info",
      "@@box-os reboot-window\n\n@@box-os distro-info",
    );
    expect(() => parseBoxOsProbe(silent)).toThrow(BoxOsProbeParseError);
    const unparsed = PUBLIC_SERVER.replace(
      "@@box-os distro-info",
      "@@box-os reboot-window\nLoadState=loaded\nActiveState=active\nNextElapseUSecRealtime=unparsed:Sun 2026-12-13 14:00:00 AEDT\nExecMainStartTimestamp=\n\n@@box-os distro-info",
    );
    expect(() => parseBoxOsProbe(unparsed)).toThrow(BoxOsProbeParseError);
  });

  test("26.04 resolves from the same table", () => {
    const resolute = PUBLIC_SERVER.replace(
      "VERSION_CODENAME=noble",
      "VERSION_CODENAME=resolute",
    );
    expect(parseBoxOsProbe(resolute).support).toEqual({
      kind: "known",
      endsOn: "2031-05-29",
      release: "26.04 LTS",
    });
  });
});

describe("boxOsProblems", () => {
  const facts = parseBoxOsProbe(PUBLIC_SERVER);

  describe("a pending reboot, against the reboot window", () => {
    const now = facts.readAt;
    const none = { securitySeen: {}, caddySince: null };
    const reboot = (rebootWindow: (typeof facts)["rebootWindow"]) =>
      boxOsProblems({ ...facts, rebootWindow }, none, now, "hosts-site").find(
        (p) => p.kind === "reboot-pending",
      )!;

    test("a scheduled window that has not had its turn: ok, its date said", () => {
      const p = reboot({
        kind: "installed",
        scheduled: true,
        nextAt: Date.UTC(2026, 11, 13, 3),
        lastRanAt: null,
      });
      expect(p.level).toBe("ok");
      expect(p.text).toBe(
        "Reboot pending for 122 days (8 kernel updates, libc6): the reboot window applies it 2026-12-13 03:00 UTC",
      );
    });

    test("a window that fired after the ask, the box still up: critical, whatever the age", () => {
      const fired = now - 3 * 60 * 60 * 1000;
      const p = reboot({
        kind: "installed",
        scheduled: true,
        nextAt: fired + 7 * DAY,
        lastRanAt: fired,
      });
      expect(p.level).toBe("critical");
      expect(p.text).toContain("the reboot window started");
      expect(p.text).toContain("and the box did not reboot");
    });

    test("a window that fired minutes ago is still waiting on apt or a deploy", () => {
      const fired = now - 10 * 60 * 1000;
      const p = reboot({
        kind: "installed",
        scheduled: true,
        nextAt: fired + 7 * DAY,
        lastRanAt: fired,
      });
      expect(p.level).toBe("info");
      expect(p.text).toContain(
        "rebooting once apt or a deploy in flight finishes",
      );
    });

    test("a window that fired before the ask has not had its turn", () => {
      expect(
        reboot({
          kind: "installed",
          scheduled: true,
          nextAt: now + DAY,
          lastRanAt: facts.reboot!.since! - DAY,
        }).level,
      ).toBe("ok");
    });

    test("no scheduled window: the age decides, and the text says why", () => {
      expect(reboot({ kind: "absent" })).toMatchObject({
        level: "critical",
        text: "Reboot pending for 122 days (8 kernel updates, libc6): no reboot window on the box (a deploy installs it)",
      });
      expect(
        reboot({
          kind: "installed",
          scheduled: false,
          nextAt: null,
          lastRanAt: null,
        }).text,
      ).toContain("the reboot window's timer is not running");
    });
  });

  describe("a server that hosts no site (box access only)", () => {
    const now = facts.readAt;
    const behind = {
      securitySeen: { zstd: now - 3 * DAY },
      caddySince: now - 8 * DAY,
    };
    const problems = boxOsProblems(
      { ...facts, rebootWindow: { kind: "absent" } },
      behind,
      now,
      "no-site",
    );

    test("a pending reboot is judged by its age, and names no deploy", () => {
      expect(problems.find((p) => p.kind === "reboot-pending")).toEqual({
        kind: "reboot-pending",
        level: "critical",
        text: "Reboot pending for 122 days (8 kernel updates, libc6): nothing of equin's reboots a server that hosts no site",
      });
    });

    test("Caddy is the owner's: never behind", () => {
      expect(problems.map((p) => p.kind)).not.toContain("caddy-behind");
    });

    test("apt lag and support apply as on any box", () => {
      expect(problems.find((p) => p.kind === "security-updates")?.level).toBe(
        "attention",
      );
      const ending = boxOsProblems(
        {
          ...facts,
          support: { kind: "known", endsOn: "2026-12-20", release: "x" },
        },
        { securitySeen: {}, caddySince: null },
        now,
        "no-site",
      ).find((p) => p.kind === "support-ending");
      expect(ending?.level).toBe("critical");
    });
  });

  test("the public server today: reboot critical, the rest still in grace", () => {
    const now = facts.readAt;
    const since = nextSince(facts, null, now);
    const problems = boxOsProblems(facts, since, now, "hosts-site");
    expect(problems.map((p) => [p.kind, p.level])).toEqual([
      ["reboot-pending", "critical"],
      ["security-updates", "ok"],
      ["caddy-behind", "ok"],
    ]);
    expect(problems[0]!.text).toBe(
      "Reboot pending for 122 days (8 kernel updates, libc6)",
    );
  });

  test("a condition that stands past its grace needs a look", () => {
    const now = facts.readAt;
    const problems = boxOsProblems(
      facts,
      {
        securitySeen: { zstd: now - 3 * DAY, parted: now - 1 * DAY },
        caddySince: now - 8 * DAY,
      },
      now,
      "hosts-site",
    );
    expect(
      problems.filter((p) => p.level === "attention").map((p) => p.kind),
    ).toEqual(["security-updates", "caddy-behind"]);
  });

  test("a security update is dated by itself, not by the set never emptying", () => {
    const now = facts.readAt;
    // zstd waited 3 days and was installed; a new one (parted) arrived today.
    const prev = { securitySeen: { zstd: now - 3 * DAY }, caddySince: null };
    const onlyParted = {
      ...facts,
      updates: {
        kind: "read" as const,
        security: ["parted"],
        securityCount: 1,
        otherCount: 0,
      },
    };
    const since = nextSince(onlyParted, prev, now);
    expect(since.securitySeen).toEqual({ parted: now });
    expect(
      boxOsProblems(onlyParted, since, now, "hosts-site").find(
        (p) => p.kind === "security-updates",
      )?.level,
    ).toBe("ok");
  });

  test("first-seen times survive a probe and clear with the condition", () => {
    const first = nextSince(facts, null, 1000);
    expect(nextSince(facts, first, 5000)).toEqual(first);
    const clean = {
      ...facts,
      updates: {
        kind: "read" as const,
        security: [],
        securityCount: 0,
        otherCount: 0,
      },
      caddy: { kind: "not-installed" as const },
    };
    expect(nextSince(clean, first, 5000)).toEqual({
      securitySeen: {},
      caddySince: null,
    });
  });

  test("stale lists and an ending release are flagged", () => {
    const stale = {
      ...facts,
      reboot: null,
      listsUpdatedAt: facts.readAt - 5 * DAY,
      // ~114 days after the probe: a plan (attention), not yet urgent.
      support: { kind: "known" as const, endsOn: "2027-04-01", release: "x" },
    };
    expect(
      boxOsProblems(
        stale,
        { securitySeen: {}, caddySince: null },
        0,
        "hosts-site",
      ).map((p) => [p.kind, p.level]),
    ).toEqual([
      ["lists-stale", "attention"],
      ["support-ending", "attention"],
      ["security-updates", "ok"],
      ["caddy-behind", "ok"],
    ]);
  });

  test("standard support within 30 days, or past, is critical", () => {
    const level = (endsOn: string) =>
      boxOsProblems(
        { ...facts, support: { kind: "known", endsOn, release: "x" } },
        { securitySeen: {}, caddySince: null },
        0,
        "hosts-site",
      ).find((p) => p.kind === "support-ending")?.level;
    expect(level("2027-01-01")).toBe("critical");
    expect(level("2026-01-01")).toBe("critical");
  });
});

describe("the last install", () => {
  const withHistory = (lines: string[]) =>
    parseBoxOsProbe(
      PUBLIC_SERVER.replace(
        "@@box-os caddy",
        ["@@box-os apt-history", ...lines, "@@box-os caddy"].join("\n"),
      ),
    ).lastInstall;

  test("an answer from before the probe read apt's history is not-read", () => {
    expect(parseBoxOsProbe(PUBLIC_SERVER).lastInstall).toEqual({
      kind: "not-read",
    });
  });

  test("groups one unattended-upgrades run's entries and names its packages", () => {
    expect(
      withHistory([
        "+0100",
        "Start-Date: 2026-11-20  06:10:00",
        "Upgrade: older:amd64 (1, 2)",
        "End-Date: 2026-11-20  06:10:02",
        "Start-Date: 2026-12-04  06:40:37",
        "Upgrade: libasound2t64:amd64 (1.2.11-1ubuntu0.5, 1.2.11-1ubuntu0.6), libasound2-data:amd64 (1.2.11-1ubuntu0.5, 1.2.11-1ubuntu0.6)",
        "End-Date: 2026-12-04  06:40:39",
        "Start-Date: 2026-12-04  06:40:44",
        "Install: linux-image-6.8.0-140-generic:amd64 (6.8.0-140.140, automatic), rsyslog:amd64 (8.2312.0-3ubuntu9.6)",
        "End-Date: 2026-12-04  06:40:46",
      ]),
    ).toEqual({
      kind: "read",
      at: Date.parse("2026-12-04T06:40:46+01:00"),
      packages: [
        "libasound2t64",
        "libasound2-data",
        "linux-image-6.8.0-140-generic",
        "rsyslog",
      ],
      packageCount: 4,
    });
  });

  test("entries that installed nothing are not a session; none at all is none", () => {
    expect(
      withHistory([
        "+0000",
        "Start-Date: 2026-12-04  06:40:37",
        "End-Date: 2026-12-04  06:40:39",
      ]),
    ).toEqual({ kind: "none" });
  });
});

describe("boxOsRemedy", () => {
  const payload = (over: Partial<BoxOsReportPayload>): BoxOsReportPayload => ({
    serverId: "srv-1",
    serverName: "ms-a2",
    problem: "reboot-pending",
    level: "critical",
    text: "",
    os: "Ubuntu",
    kernel: "6.8",
    scope: "hosts-site",
    ...over,
  });

  test("a server that hosts no site is told of no deploy, and read by itself", () => {
    for (const problem of [
      "reboot-pending",
      "security-updates",
      "lists-stale",
    ] as const) {
      const text = boxOsRemedy(payload({ problem, scope: "no-site" }));
      expect(text).not.toContain("deploy the site");
      expect(text).not.toContain("20auto-upgrades");
      expect(text).toContain("./equin box run --server srv-1");
    }
  });

  test("a site's server keeps its deploy remedy", () => {
    expect(boxOsRemedy(payload({}))).toContain("deploy the site once");
  });
});

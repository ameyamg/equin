import { ownFailure } from "@plugins/shell/plugins/health-report/web";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseBoxOsProbe, type BoxOsRow } from "../../core";
import { boxOsStatus } from "./status";

const facts = parseBoxOsProbe(
  readFileSync(
    join(
      import.meta.dir,
      "../../core/internal/probe.public-server-2026-12-08.txt",
    ),
    "utf8",
  ),
);
const checkedAt = new Date(facts.readAt);
const row = (over: Partial<BoxOsRow> = {}): BoxOsRow => ({
  serverId: "srv-1",
  checkedAt,
  read: { kind: "read", facts, scope: "hosts-site" },
  securitySeen: Object.fromEntries(
    (facts.updates.kind === "read" ? facts.updates.security : []).map((p) => [
      p,
      facts.readAt,
    ]),
  ),
  caddySince: checkedAt,
  ...over,
});

describe("boxOsStatus", () => {
  test("the public server today", () => {
    expect(boxOsStatus(row(), facts.readAt)).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary:
        "Reboot pending for 122 days (8 kernel updates, libc6) · 7 security updates waiting · Caddy 2.11.4, 2.11.9 available · 67 other updates waiting",
    });
  });

  test("not known is never ok", () => {
    // Only main probes: a server never probed here does not grey the dot.
    expect(boxOsStatus(undefined, 0).state).toBe("not-applicable");
    // An old probe keeps its verdict and says how old it is.
    expect(
      boxOsStatus(row(), facts.readAt + 2 * 24 * 3600_000).summary,
    ).toEndWith(" · as of 2 days ago");
    expect(
      boxOsStatus(
        row({
          read: {
            kind: "unreadable",
            reason: "no-inspect-key",
            sshFailure: null,
            message: "No inspect key yet",
          },
        }),
        0,
      ),
    ).toEqual({ state: "unknown", summary: "No inspect key yet" });
  });

  test("a server that hosts no site is not judged by what a deploy installs", () => {
    expect(
      boxOsStatus(
        row({
          read: {
            kind: "read",
            facts: { ...facts, rebootWindow: { kind: "absent" } },
            scope: "no-site",
          },
        }),
        facts.readAt,
      ),
    ).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary:
        "Reboot pending for 122 days (8 kernel updates, libc6): nothing of equin's reboots a server that hosts no site · 7 security updates waiting · 67 other updates waiting",
    });
  });

  test("a demo's stand-in draws no row", () => {
    expect(
      boxOsStatus(
        row({
          read: {
            kind: "unreadable",
            reason: "stand-in",
            sshFailure: null,
            message: "",
          },
        }),
        0,
      ).state,
    ).toBe("absent");
  });

  test("a box keeping up is ok", () => {
    const clean = {
      ...facts,
      reboot: null,
      updates: {
        kind: "read" as const,
        security: [],
        securityCount: 0,
        otherCount: 0,
      },
      caddy: {
        kind: "installed" as const,
        installed: "2.11.9",
        candidate: "2.11.9",
      },
    };
    expect(
      boxOsStatus(
        row({ read: { kind: "read", facts: clean, scope: "hosts-site" } }),
        facts.readAt,
      ),
    ).toEqual({ state: "ok", summary: "Ubuntu 24.04.4 LTS up to date" });
  });

  test("a security update the daily cycle has not had its turn at is said, the row green", () => {
    const fresh = {
      ...facts,
      reboot: null,
      updates: {
        kind: "read" as const,
        security: ["libc6"],
        securityCount: 1,
        otherCount: 0,
      },
      caddy: {
        kind: "installed" as const,
        installed: "2.11.9",
        candidate: "2.11.9",
      },
    };
    expect(
      boxOsStatus(
        row({
          read: { kind: "read", facts: fresh, scope: "hosts-site" },
          securitySeen: { libc6: facts.readAt - 5 * 3600_000 },
        }),
        facts.readAt,
      ),
    ).toEqual({
      state: "ok",
      summary: "1 security update waiting for 5 hours",
    });
  });
});

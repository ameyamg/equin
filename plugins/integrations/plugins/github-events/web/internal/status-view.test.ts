import { ownFailure } from "@plugins/shell/plugins/health-report/web";
import { describe, expect, test } from "bun:test";
import type { ForwarderStatus, GitHubEventsStatus } from "../../core";
import { githubEventsHealth } from "./status-view";

const refetch = async () => {};
const ready = (data: GitHubEventsStatus) =>
  ({ status: "ready", data, refetch }) as const;
const since = "2026-11-18T10:00:00.000Z";
const fwd = (
  repo: string,
  state: ForwarderStatus["state"],
  detail: string | null = null,
): ForwarderStatus => ({ repo, state, detail, since, dial: null });

describe("the GitHub events row", () => {
  test("is absent off the publisher and without the computer", () => {
    expect(githubEventsHealth(ready({ kind: "off" }))).toEqual({
      state: "absent",
    });
    expect(
      githubEventsHealth({ status: "unavailable", message: "no machine" }),
    ).toEqual({ state: "absent" });
  });

  test("not set up says why and how to fix it", () => {
    expect(
      githubEventsHealth(
        ready({
          kind: "not-set-up",
          reason: "the gh webhook extension is not installed",
          fix: "gh extension install cli/gh-webhook",
        }),
      ),
    ).toEqual({
      state: "attention",
      causedBy: ownFailure,
      title: "GitHub events not set up",
      summary:
        "Not set up: the gh webhook extension is not installed — run `gh extension install cli/gh-webhook`",
    });
  });

  test("connected once GitHub pinged every forwarder", () => {
    expect(
      githubEventsHealth(
        ready({
          kind: "on",
          forwarders: [fwd("a/x", "connected"), fwd("a/y", "connected")],
        }),
      ),
    ).toEqual({ state: "ok", summary: "Connected · 2 repos" });
  });

  test("connecting pulses; reconnecting is attention, pulsing, with why", () => {
    expect(
      githubEventsHealth(
        ready({
          kind: "on",
          forwarders: [fwd("a/x", "connected"), fwd("a/y", "connecting")],
        }),
      ),
    ).toEqual({
      state: "info",
      summary: "Connecting 1 repo…",
      transitioning: true,
    });
    expect(
      githubEventsHealth(
        ready({
          kind: "on",
          forwarders: [fwd("a/x", "reconnecting", "websocket closed")],
        }),
      ),
    ).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Reconnecting — a/x: websocket closed",
      transitioning: true,
    });
  });

  test("reconnecting forwarders that never reached GitHub are the internet's", () => {
    const dial = (at: number) =>
      ({
        kind: "unreachable",
        host: "github.com",
        code: "ENOTFOUND",
        at,
      }) as const;
    const offline = (repo: string, at: number): ForwarderStatus => ({
      ...fwd(repo, "reconnecting", "dial tcp: lookup github.com: no such host"),
      dial: dial(at),
    });
    expect(
      githubEventsHealth(
        ready({
          kind: "on",
          forwarders: [offline("a/x", 10), offline("a/y", 20)],
        }),
      ),
    ).toMatchObject({
      state: "attention",
      transitioning: true,
      causedBy: { cause: "internet", at: 20 },
    });
    // One that died for its own reason keeps the row's own failure.
    expect(
      githubEventsHealth(
        ready({
          kind: "on",
          forwarders: [offline("a/x", 10), fwd("a/y", "reconnecting", "boom")],
        }),
      ),
    ).toHaveProperty("causedBy", ownFailure);
  });

  test("a forwarder that gave up is attention, named", () => {
    expect(
      githubEventsHealth(
        ready({
          kind: "on",
          forwarders: [
            fwd("a/x", "failed", "HTTP 404: Not Found"),
            fwd("a/y", "reconnecting"),
          ],
        }),
      ),
    ).toMatchObject({
      state: "attention",
      causedBy: ownFailure,
      title: "GitHub events stopped",
      summary: "Forwarder gave up — a/x: HTTP 404: Not Found",
    });
  });
});

import { ownFailure } from "@plugins/shell/plugins/health-report/web";
import { describe, expect, test } from "bun:test";
import type {
  ChannelStatus,
  ChannelStatuses,
  LiveRecovery,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { PUSH_STALL_MS } from "@plugins/infra/plugins/health/web";
import { connectionHealth } from "./connection-health";

/** Both sockets' states, with each server's latest reported flush age (ms). */
function sockets(
  worktree: ChannelStatus,
  central: ChannelStatus,
  pushStallMs: Partial<ChannelStatuses["serverPushStallMs"]> = {},
  stalledResources: Partial<ChannelStatuses["serverStalledResources"]> = {},
): ChannelStatuses {
  return {
    worktree,
    central,
    serverPushStallMs: { worktree: 0, central: 0, ...pushStallMs },
    serverStalledResources: { worktree: [], central: [], ...stalledResources },
  };
}

const MIN = 60_000;

describe("connectionHealth", () => {
  test("both sockets open is ok", () => {
    expect(connectionHealth(sockets("open", "open"))).toEqual({
      state: "ok",
      summary: "Server and central connected",
    });
  });

  test("a closed socket is critical and names which", () => {
    expect(connectionHealth(sockets("closed", "open"))).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary: "Server disconnected",
    });
    expect(connectionHealth(sockets("open", "closed"))).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary: "Central disconnected",
    });
    expect(connectionHealth(sockets("closed", "closed"))).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary: "Server and central disconnected",
    });
  });

  test("closed outranks the other socket reconnecting", () => {
    expect(connectionHealth(sockets("reconnecting", "closed"))).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary: "Central disconnected",
    });
  });

  test("a (re)connecting socket is attention, transitioning, and names which", () => {
    expect(connectionHealth(sockets("reconnecting", "open"))).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Reconnecting to server…",
      transitioning: true,
    });
    expect(connectionHealth(sockets("open", "connecting"))).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Connecting to central…",
      transitioning: true,
    });
  });

  test("both sockets on the way back share one verb when they can", () => {
    expect(connectionHealth(sockets("reconnecting", "reconnecting"))).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Reconnecting to server and central…",
      transitioning: true,
    });
    expect(connectionHealth(sockets("reconnecting", "connecting"))).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Reconnecting to server, connecting to central…",
      transitioning: true,
    });
  });
});

describe("connectionHealth — a socket the page never opened", () => {
  test("central unopened is not pending: the row names only the server", () => {
    expect(connectionHealth(sockets("open", "unopened"))).toEqual({
      state: "ok",
      summary: "Server connected",
    });
  });

  test("central unopened leaves the server's own state", () => {
    expect(connectionHealth(sockets("reconnecting", "unopened"))).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Reconnecting to server…",
      transitioning: true,
    });
    expect(connectionHealth(sockets("closed", "unopened"))).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary: "Server disconnected",
    });
  });

  test("nothing opened yet is unknown, not connecting", () => {
    expect(connectionHealth(sockets("unopened", "unopened"))).toEqual({
      state: "unknown",
      summary: "No live connection opened yet",
    });
  });
});

describe("connectionHealth — live updates stuck behind a server flush", () => {
  test("a server flush open for 30 s or more is critical, with how long", () => {
    expect(
      connectionHealth(sockets("open", "open", { worktree: 3 * MIN + 20_000 })),
    ).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary:
        "Connected, but live updates have been stuck for 3 min — changes are saved but won't appear until the server restarts",
    });
    expect(
      connectionHealth(sockets("open", "open", { worktree: PUSH_STALL_MS })),
    ).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary:
        "Connected, but live updates have been stuck for 30 s — changes are saved but won't appear until the server restarts",
    });
  });

  test("names central, or both, and reports the longer stall", () => {
    expect(
      connectionHealth(sockets("open", "open", { central: 25 * MIN })),
    ).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary:
        "Connected, but live updates have been stuck for 25 min — changes are saved but won't appear until central restarts",
    });
    expect(
      connectionHealth(
        sockets("open", "open", { worktree: 2 * MIN, central: 65 * MIN }),
      ),
    ).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary:
        "Connected, but live updates have been stuck for 1 h 5 min — changes are saved but won't appear until the server and central restart",
    });
  });

  test("below 30 s nothing changes", () => {
    expect(
      connectionHealth(
        sockets("open", "open", { worktree: PUSH_STALL_MS - 1, central: 5 }),
      ),
    ).toEqual({ state: "ok", summary: "Server and central connected" });
    expect(
      connectionHealth(
        sockets("open", "reconnecting", { worktree: PUSH_STALL_MS - 1 }),
      ),
    ).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Reconnecting to central…",
      transitioning: true,
    });
  });

  test("a closed socket still outranks a stuck one", () => {
    expect(
      connectionHealth(sockets("open", "closed", { worktree: 10 * MIN })),
    ).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary: "Central disconnected",
    });
  });

  test("a stuck server outranks the other socket reconnecting", () => {
    expect(
      connectionHealth(sockets("open", "reconnecting", { worktree: 4 * MIN }))
        .summary,
    ).toBe(
      "Connected, but live updates have been stuck for 4 min — changes are saved but won't appear until the server restarts",
    );
  });

  test("a socket that is not open never reads as stuck", () => {
    expect(
      connectionHealth(sockets("reconnecting", "open", { worktree: 10 * MIN })),
    ).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Reconnecting to server…",
      transitioning: true,
    });
  });
});

describe("connectionHealth — one resource stuck while the rest flow", () => {
  test("names the resource and says everything else still updates", () => {
    expect(
      connectionHealth(
        sockets(
          "open",
          "open",
          {},
          {
            worktree: [{ key: "host-fs.peek", ms: 93_000 }],
          },
        ),
      ),
    ).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary:
        "Live updates stuck for 1 min on host-fs.peek — everything else is still updating",
    });
  });

  test("names two, then counts the rest, across both servers, with the longest age", () => {
    expect(
      connectionHealth(
        sockets(
          "open",
          "open",
          {},
          {
            worktree: [
              { key: "a", ms: 5 * MIN },
              { key: "b", ms: 2 * MIN },
              { key: "c", ms: PUSH_STALL_MS },
            ],
            central: [{ key: "d", ms: 7 * MIN }],
          },
        ),
      ).summary,
    ).toBe(
      "Live updates stuck for 7 min on a, b and 2 others — everything else is still updating",
    );
  });

  test("below 30 s, or on a socket that is not open, nothing changes", () => {
    expect(
      connectionHealth(
        sockets(
          "open",
          "open",
          {},
          {
            worktree: [{ key: "a", ms: PUSH_STALL_MS - 1 }],
          },
        ),
      ),
    ).toEqual({ state: "ok", summary: "Server and central connected" });
    expect(
      connectionHealth(
        sockets(
          "reconnecting",
          "open",
          {},
          {
            worktree: [{ key: "a", ms: 10 * MIN }],
          },
        ),
      ).summary,
    ).toBe("Reconnecting to server…");
  });

  test("every push stopped outranks one resource stuck", () => {
    expect(
      connectionHealth(
        sockets(
          "open",
          "open",
          { worktree: 2 * MIN },
          {
            worktree: [{ key: "a", ms: 10 * MIN }],
          },
        ),
      ).state,
    ).toBe("critical");
  });
});

describe("connectionHealth — catching up after a reconnect", () => {
  const replaying = (
    socket: "worktree" | "central",
    replayed: number,
  ): LiveRecovery => ({ socket, droppedAt: 0, phase: "replaying", replayed });

  test("an open socket whose replay is still answering is calm info, transitioning", () => {
    expect(
      connectionHealth(sockets("open", "open"), [replaying("worktree", 1671)]),
    ).toEqual({
      state: "info",
      summary:
        "Catching up after reconnecting to server — refreshing 1,671 live reads…",
      transitioning: true,
    });
  });

  test("still reconnecting says so, not catching up", () => {
    expect(
      connectionHealth(sockets("reconnecting", "open"), [
        {
          socket: "worktree",
          droppedAt: 0,
          phase: "reconnecting",
          replayed: 0,
        },
      ]).state,
    ).toBe("attention");
  });

  test("a closed socket outranks the other catching up", () => {
    expect(
      connectionHealth(sockets("open", "closed"), [replaying("worktree", 3)])
        .state,
    ).toBe("critical");
  });

  test("both catching up are named together", () => {
    expect(
      connectionHealth(sockets("open", "open"), [
        replaying("worktree", 1),
        replaying("central", 2),
      ]).summary,
    ).toBe(
      "Catching up after reconnecting to server and central — refreshing 3 live reads…",
    );
  });
});

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import {
  DrainSlowPayloadSchema,
  drainSlowMessage,
  GatewayDrainNoteSchema,
} from "./reports";

// The note the gateway's Go writer produces (its own test asserts it marshals
// exactly this): the cross-language contract, read by both sides.
const GOLDEN = join(REPO_ROOT, "gateway/testdata/drain-note.json");

const base = {
  kind: "backend",
  label: "website",
  pid: 98028,
  heldPastSwitchMs: 24_000,
  thresholdMs: 10_000,
  slot: "/x/main-slots/slot-4",
  commit: null,
  stillHolding: false,
};

describe("main-slot-drain-slow", () => {
  test("the gateway's drain note parses, and the message names what the drain waited on", () => {
    const note = GatewayDrainNoteSchema.parse(
      JSON.parse(readFileSync(GOLDEN, "utf8")),
    );
    const d = DrainSlowPayloadSchema.parse({ ...base, gatewayDrain: note });
    expect(drainSlowMessage(d)).toBe(
      "backend website (pid 98028) held main slot /x/main-slots/slot-4 24 s after its app switched away; the gateway's drain waited on POST /api/mcp/conv-1796876211-hu5ktd (30 s, cut at the drain timeout)",
    );
  });

  test("a report filed before the note existed reads as none", () => {
    const d = DrainSlowPayloadSchema.parse(base);
    expect(d.gatewayDrain).toBeNull();
    expect(drainSlowMessage(d)).toBe(
      "backend website (pid 98028) held main slot /x/main-slots/slot-4 24 s after its app switched away",
    );
  });

  test("past three requests, the rest are counted", () => {
    const held = (path: string, heldMs: number) => ({
      method: "POST",
      path,
      userAgent: "",
      principal: "owner",
      remoteAddr: "",
      openedAt: 0,
      openBeforeMs: 0,
      heldMs,
      stillOpen: false,
    });
    const d = DrainSlowPayloadSchema.parse({
      ...base,
      gatewayDrain: {
        pid: 98028,
        worktree: "website",
        startedAt: 0,
        waitedMs: 20_000,
        timedOut: false,
        requests: 5,
        held: [held("/a", 20_000), held("/b", 3_000), held("/c", 1_000)],
      },
    });
    expect(drainSlowMessage(d)).toEndWith(
      "; the gateway's drain waited on POST /a (20 s), POST /b (3 s), POST /c (1 s) and 2 more",
    );
  });
});

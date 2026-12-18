import { describe, expect, test } from "bun:test";
import {
  agentPolicySettings,
  hookCommand,
} from "@plugins/framework/plugins/tooling/plugins/guards/plugins/agent-policy/core";
import type { CompactionHookEntry } from "@plugins/conversations/plugins/compaction-context/core";
import type { StopGateHookEntry } from "@plugins/conversations/plugins/stop-gate/core";
import { relaunchOptions, sdkLaunchOptions } from "./launch-options";

const COMPACTION: CompactionHookEntry = {
  type: "command",
  command: hookCommand({ checkout: "/srv", script: "bin/compaction.ts" }),
  timeout: 60,
};
const STOP_GATE: StopGateHookEntry = {
  type: "command",
  command: hookCommand({ checkout: "/srv", script: "bin/stop-gate.ts" }),
  timeout: 30,
};
const OWN_HOOKS = {
  SessionStart: [{ matcher: "compact", hooks: [COMPACTION] }],
  Stop: [{ hooks: [STOP_GATE] }],
};

const base = {
  cwd: "/w",
  hookEntries: { compaction: COMPACTION, stopGate: STOP_GATE },
  session: { kind: "new" },
} as const;
const CHECKOUT = { guards: { from: "checkout" }, settings: {} } as const;

describe("sdkLaunchOptions", () => {
  test("a worktree launch: the CLI's default sources, no MCP override", () => {
    const o = sdkLaunchOptions({
      ...base,
      launch: CHECKOUT,
      prompt: { turnId: "turn-1", text: "hi" },
    });
    expect(o).toMatchObject({
      cwd: "/w",
      settingSources: ["user", "project", "local"],
      mcpServers: null,
      strictMcpConfig: false,
      resume: null,
      fork: false,
      prompt: { turnId: "turn-1", text: "hi" },
      model: null,
      effort: null,
    });
    // The checkout's own settings carry the agent policy; the launch adds
    // only its own hooks, so the hook commands and their scripts share a commit.
    expect(o.guardsRoot).toBe("/w");
    expect(o.settings).toEqual({
      promptSuggestionEnabled: false,
      autoMemoryEnabled: false,
      hooks: OWN_HOOKS,
      permissions: { deny: [] },
    });
  });

  test("a checkout launch that does not load project settings throws: it would run unguarded", () => {
    expect(() =>
      sdkLaunchOptions({
        ...base,
        launch: { ...CHECKOUT, settingSources: ["user"] },
      }),
    ).toThrow(/unguarded/);
  });

  test("a scratch fragment maps onto the SDK's own options one to one", () => {
    const o = sdkLaunchOptions({
      ...base,
      launch: {
        settingSources: ["project"],
        mcpServers: { equin: { type: "http", url: "http://x/mcp" } },
        strictMcpConfig: true,
        permissions: { allow: ["Read"], deny: ["Bash"] },
        guards: { from: "launch", root: "/repo" },
        settings: {},
      },
    });
    const policy = agentPolicySettings();
    expect(o.settingSources).toEqual(["project"]);
    expect(o.mcpServers).toEqual({
      equin: { type: "http", url: "http://x/mcp" },
    });
    expect(o.strictMcpConfig).toBe(true);
    // The launch carries the agent policy: its hooks, and its deny rules
    // first with the workspace's added to them.
    expect(o.settings.hooks).toEqual({ ...policy.hooks, ...OWN_HOOKS });
    expect(o.settings.permissions).toEqual({
      allow: ["Read"],
      deny: [...policy.permissions.deny, "Bash"],
    });
    expect(o.guardsRoot).toBe("/repo");
    expect(o.prompt).toBeNull();
  });

  test("instructions ride the system prompt, not the first turn", () => {
    const o = sdkLaunchOptions({
      ...base,
      launch: CHECKOUT,
      prompt: { turnId: "turn-1", text: "hi" },
      appendSystemPrompt: "be terse",
    });
    expect(o).toMatchObject({
      prompt: { turnId: "turn-1", text: "hi" },
      appendSystemPrompt: "be terse",
    });
    expect(
      sdkLaunchOptions({ ...base, launch: CHECKOUT }).appendSystemPrompt,
    ).toBeNull();
  });

  test("a fragment setting a key the launch already sets throws", () => {
    expect(() =>
      sdkLaunchOptions({
        ...base,
        launch: { ...CHECKOUT, settings: { hooks: {} } },
      }),
    ).toThrow(/hooks/);
  });

  test("a fork runs under a new id, decided now", () => {
    const o = sdkLaunchOptions({
      ...base,
      launch: CHECKOUT,
      session: { kind: "fork", from: "sid" },
    });
    expect(o).toMatchObject({ resume: "sid", fork: true });
    expect(o.sessionId).not.toBe("sid");
  });

  test("the session id is known at launch", () => {
    const resumed = sdkLaunchOptions({
      ...base,
      launch: CHECKOUT,
      session: { kind: "resume", id: "sid" },
    });
    expect(resumed).toMatchObject({ resume: "sid", sessionId: "sid" });
    const fresh = sdkLaunchOptions({ ...base, launch: CHECKOUT });
    expect(fresh.sessionId).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("a session started over keeps its id, without --resume", () => {
    const o = sdkLaunchOptions({
      ...base,
      launch: CHECKOUT,
      session: { kind: "start-over", id: "sid" },
    });
    expect(o).toMatchObject({ resume: null, fork: false, sessionId: "sid" });
  });
});

describe("relaunchOptions", () => {
  const prev = sdkLaunchOptions({
    ...base,
    launch: CHECKOUT,
    prompt: { turnId: "turn-0", text: "first" },
    appendSystemPrompt: "be terse",
    session: { kind: "fork", from: "src" },
  });

  test("a rewind resumes at the message before the turn, dropping it", () => {
    expect(
      relaunchOptions(prev, {
        kind: "rewind",
        id: "sid",
        anchorUuid: "a-1",
        promptUuid: "p-2",
      }),
    ).toMatchObject({
      resume: "sid",
      resumeAt: "a-1",
      resumeDropsTurn: "p-2",
      sessionId: "sid",
      fork: false,
      prompt: null,
      appendSystemPrompt: "be terse",
      cwd: "/w",
    });
  });

  test("a start-over keeps the conversation's own session id", () => {
    expect(relaunchOptions(prev, { kind: "start-over", id: "sid" })).toEqual({
      ...prev,
      resume: null,
      resumeAt: null,
      resumeDropsTurn: null,
      fork: false,
      prompt: null,
      sessionId: "sid",
    });
  });

  test("a resume carries the session on from its end", () => {
    expect(relaunchOptions(prev, { kind: "resume", id: "sid" })).toMatchObject({
      resume: "sid",
      resumeAt: null,
      fork: false,
      sessionId: "sid",
    });
  });
});

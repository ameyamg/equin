import { describe, expect, test } from "bun:test";
import { WORKSPACE_KINDS } from "@plugins/conversations/plugins/workspace/core";
import {
  exitWhenPrompt,
  mandatePushLine,
  pushExitPromptsConfig,
  pushPolicyPrompt,
} from "./prompts";

// Today's words, captured from the constants the config replaced
// (PUSH_POLICY_TEXT / MANDATE_PUSH_POLICY_TEXT / EXIT_WHEN_TEXT): the
// defaults must render them byte for byte.
const prompts = pushExitPromptsConfig.defaults;

const PUSH = {
  "on-request":
    'Push only when the user asks you to, with `./equin push -m "…"` — never on your own initiative.',
  never:
    "Do NOT push. When the build is `ok`, stop and raise a flag so a person reviews the branch — say what changed and why.",
  safe: 'Push with `./equin push -m "…"` ONLY if the change is uncontroversial: small and local, no behaviour or API a person relies on changes, no design choice is left to make, and every check passes. **You are authorized to push such a change without asking.** Anything else: do NOT push — raise a flag that says what needs a decision.',
  checks:
    '**You are authorized to push this task\'s change without asking** once every check passes and the build is `ok`: `./equin push -m "…"`.',
} as const;

const EXIT = {
  "on-request":
    "When the user asks you to wrap up, you may close this conversation with `exit_clean` once your work landed and there is nothing they need to know. Never call it on your own: the conversation stays open for review.",
  "when-done":
    "Close this conversation with `exit_clean` on your own — without waiting to be asked — but only once the whole session is finished: your change pushed and the push landed (or, when your push policy keeps you from pushing, your flag raised), no build, push, test or other `./equin` op still running, and nothing left to do. If a push is still to run or in flight, finish it first (`./equin await <op>` until it settles) and only then close. Whoever supervises you can still message you: that resumes you.",
} as const;

// A worktree conversation (equin's own checkout) reads exactly today's words.
const worktree = WORKSPACE_KINDS.worktree.lands;
const repo = WORKSPACE_KINDS.repo.lands;
const scratch = WORKSPACE_KINDS.scratch.lands;

describe("push and exit prompts render today's text in a worktree", () => {
  for (const policy of ["on-request", "never", "safe", "checks"] as const) {
    test(`push policy ${policy}`, () => {
      expect<unknown>(pushPolicyPrompt(prompts, policy)).toBe(PUSH[policy]);
    });
  }
  for (const policy of ["never", "safe", "checks"] as const) {
    test(`mandate line ${policy}`, () => {
      expect<unknown>(mandatePushLine(prompts, policy, worktree)).toBe(
        `Pushing: ${PUSH[policy]}`,
      );
    });
  }
  test("no mandate line on request: equin's CLAUDE.md says it", () => {
    expect(mandatePushLine(prompts, "on-request", worktree)).toBeNull();
  });
  for (const when of ["on-request", "when-done"] as const) {
    test(`exit ${when}`, () => {
      expect<unknown>(exitWhenPrompt(prompts, when, worktree)).toBe(EXIT[when]);
    });
  }
});

describe("the lines follow how the conversation's workspace lands its work", () => {
  test("a repository lands with the land tool, never ./equin push", () => {
    for (const policy of ["on-request", "never", "safe", "checks"] as const) {
      const line = String(mandatePushLine(prompts, policy, repo));
      expect(line).toStartWith("Landing: ");
      expect(line).not.toContain("./equin");
    }
    expect(String(mandatePushLine(prompts, "checks", repo))).toContain(
      "`land` tool",
    );
    const exit = String(exitWhenPrompt(prompts, "when-done", repo));
    expect(exit).toContain("`land` tool");
    expect(exit).not.toContain("./equin");
  });

  test("a repository's agent is told to land only when asked: its CLAUDE.md is not equin's", () => {
    expect<unknown>(mandatePushLine(prompts, "on-request", repo)).toBe(
      "Landing: Land only when the user asks you to, with the `land` tool — never on your own initiative.",
    );
  });

  test("a scratch workspace pushes nothing: no push line, a delivery exit", () => {
    for (const policy of ["on-request", "never", "safe", "checks"] as const)
      expect(mandatePushLine(prompts, policy, scratch)).toBeNull();
    const exit = String(exitWhenPrompt(prompts, "when-done", scratch));
    expect(exit).toContain("delivered");
    expect(exit).not.toContain("./equin");
  });

  test("on request reads the same everywhere", () => {
    for (const lands of [worktree, repo, scratch])
      expect<unknown>(exitWhenPrompt(prompts, "on-request", lands)).toBe(
        EXIT["on-request"],
      );
  });
});

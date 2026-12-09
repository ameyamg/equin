import { describe, expect, test } from "bun:test";
import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import { resolveStatedWorkspace } from "./resolve-stated";

const game: WorkspaceSpec = { kind: "repo", project: "game" };
const tools: WorkspaceSpec = { kind: "repo", project: "tools" };
const scratch: WorkspaceSpec = { kind: "scratch", profile: "p", input: {} };

describe("resolveStatedWorkspace", () => {
  test("nothing stated up the chain: the worktree", () => {
    expect(resolveStatedWorkspace([])).toEqual({ kind: "worktree" });
  });

  test("the task's own workspace wins, whatever its ancestors state", () => {
    expect(
      resolveStatedWorkspace([
        { depth: 0, spec: scratch },
        { depth: 1, spec: game },
      ]),
    ).toEqual(scratch);
  });

  test("no own workspace: the NEAREST ancestor's repo", () => {
    expect(
      resolveStatedWorkspace([
        { depth: 3, spec: tools },
        { depth: 1, spec: game },
      ]),
    ).toEqual(game);
  });

  test("an ancestor's scratch workspace is not followed (a repo above it is)", () => {
    expect(resolveStatedWorkspace([{ depth: 1, spec: scratch }])).toEqual({
      kind: "worktree",
    });
    expect(
      resolveStatedWorkspace([
        { depth: 1, spec: scratch },
        { depth: 2, spec: game },
      ]),
    ).toEqual(game);
  });

  test("an ancestor's stated worktree (the opt-out) stops the walk", () => {
    expect(
      resolveStatedWorkspace([
        { depth: 1, spec: { kind: "worktree" } },
        { depth: 2, spec: game },
      ]),
    ).toEqual({ kind: "worktree" });
    expect(
      resolveStatedWorkspace([
        { depth: 1, spec: scratch },
        { depth: 2, spec: { kind: "worktree" } },
        { depth: 3, spec: game },
      ]),
    ).toEqual({ kind: "worktree" });
  });
});

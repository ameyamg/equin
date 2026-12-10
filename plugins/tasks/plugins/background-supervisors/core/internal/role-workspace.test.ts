import { describe, expect, test } from "bun:test";
import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import { backgroundSupervisorIdKind } from "./id-kinds";
import { roleSharesProject, roleWithWorkspace } from "./role-workspace";

const id = (s: string) =>
  backgroundSupervisorIdKind.parse(`srole-1795600000-${s}`);
const game: WorkspaceSpec = { kind: "repo", project: "game" };
const art: WorkspaceSpec = { kind: "repo", project: "art" };

const roles = [
  { id: id("game02"), workspace: game },
  { id: id("game01"), workspace: game },
  { id: id("art001"), workspace: art },
  { id: id("misc01"), workspace: null },
];

describe("role workspace", () => {
  test("a project's role: the one whose workspace is that project, smallest id first", () => {
    const isProject = (p: string) => (ws: WorkspaceSpec) =>
      ws.kind === "repo" && ws.project === p;
    expect(roleWithWorkspace(roles, isProject("game"))?.id).toBe(id("game01"));
    expect(roleWithWorkspace(roles, isProject("art"))?.id).toBe(id("art001"));
    expect(roleWithWorkspace(roles, isProject("none"))).toBeNull();
  });

  test("a conversation shares a project only with roles of its own project", () => {
    const worktree: WorkspaceSpec = { kind: "worktree" };
    expect(roleSharesProject({ workspace: game }, game)).toBe(true);
    expect(roleSharesProject({ workspace: art }, game)).toBe(false);
    expect(roleSharesProject({ workspace: null }, game)).toBe(false);
    expect(roleSharesProject({ workspace: null }, worktree)).toBe(true);
    expect(roleSharesProject({ workspace: game }, worktree)).toBe(false);
  });
});

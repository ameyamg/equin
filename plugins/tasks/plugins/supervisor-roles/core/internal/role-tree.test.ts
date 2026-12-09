import { describe, expect, test } from "bun:test";
import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import { supervisorRoleIdKind } from "./id-kinds";
import {
  effectiveRoleWorkspace,
  isRoleAncestor,
  roleActsFor,
  roleAncestors,
} from "./role-tree";

const id = (s: string) => supervisorRoleIdKind.parse(`srole-1795600000-${s}`);
const game: WorkspaceSpec = { kind: "repo", project: "game" };
const art: WorkspaceSpec = { kind: "repo", project: "art" };

// game ▸ battle ▸ vfx ; game ▸ overworld (own project) ; misc
const roles = [
  { id: id("game01"), parentRoleId: null, workspace: game },
  { id: id("battl1"), parentRoleId: id("game01"), workspace: null },
  { id: id("vfx001"), parentRoleId: id("battl1"), workspace: null },
  { id: id("ovrwl1"), parentRoleId: id("game01"), workspace: art },
  { id: id("misc01"), parentRoleId: null, workspace: null },
];

describe("role tree", () => {
  test("ancestors, nearest first", () => {
    expect(roleAncestors(id("vfx001"), roles).map((r) => r.id)).toEqual([
      id("battl1"),
      id("game01"),
    ]);
    expect(roleAncestors(id("game01"), roles)).toEqual([]);
  });

  test("an ancestor role acts for its descendants' work, never the reverse or a sibling", () => {
    expect(roleActsFor(id("game01"), id("vfx001"), roles)).toBe(true);
    expect(roleActsFor(id("battl1"), id("battl1"), roles)).toBe(true);
    expect(roleActsFor(id("vfx001"), id("game01"), roles)).toBe(false);
    expect(roleActsFor(id("battl1"), id("ovrwl1"), roles)).toBe(false);
    expect(roleActsFor(id("misc01"), id("vfx001"), roles)).toBe(false);
    expect(isRoleAncestor(id("battl1"), id("battl1"), roles)).toBe(false);
  });

  test("effective workspace: own, else the nearest ancestor's, else none", () => {
    expect(effectiveRoleWorkspace(id("vfx001"), roles)).toEqual(game);
    expect(effectiveRoleWorkspace(id("ovrwl1"), roles)).toEqual(art);
    expect(effectiveRoleWorkspace(id("misc01"), roles)).toBeNull();
  });

  test("a cycle is refused loudly", () => {
    const cyclic = [
      { id: id("aaaaa1"), parentRoleId: id("bbbbb1") },
      { id: id("bbbbb1"), parentRoleId: id("aaaaa1") },
    ];
    expect(() => roleAncestors(id("aaaaa1"), cyclic)).toThrow(/cycle/);
  });
});

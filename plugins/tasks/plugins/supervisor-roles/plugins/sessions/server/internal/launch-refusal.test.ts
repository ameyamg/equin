import { describe, expect, test } from "bun:test";
import { supervisorRoleIdKind } from "@plugins/tasks/plugins/supervisor-roles/core";
import { launchRoleRefusal } from "./launch-refusal";

const id = (s: string) => supervisorRoleIdKind.parse(`srole-1795600000-${s}`);
const roles = [
  { id: id("game01"), parentRoleId: null },
  { id: id("battl1"), parentRoleId: id("game01") },
  { id: id("vfx001"), parentRoleId: id("battl1") },
  { id: id("ovrwl1"), parentRoleId: id("game01") },
  { id: id("misc01"), parentRoleId: null },
];

describe("launch_role_session refusals", () => {
  test("a descendant at any depth may be launched", () => {
    expect(launchRoleRefusal(id("game01"), id("battl1"), roles)).toBeNull();
    expect(launchRoleRefusal(id("game01"), id("vfx001"), roles)).toBeNull();
  });

  test("not a descendant: own role, parent, sibling, unrelated, unknown", () => {
    expect(launchRoleRefusal(id("game01"), id("game01"), roles)).toMatch(
      /your own role/,
    );
    expect(launchRoleRefusal(id("battl1"), id("game01"), roles)).toMatch(
      /not a sub-role/,
    );
    expect(launchRoleRefusal(id("battl1"), id("ovrwl1"), roles)).toMatch(
      /not a sub-role/,
    );
    expect(launchRoleRefusal(id("misc01"), id("vfx001"), roles)).toMatch(
      /not a sub-role/,
    );
    expect(
      launchRoleRefusal(id("game01"), "srole-1795600000-nope01", roles),
    ).toMatch(/No supervisor role/);
  });
});

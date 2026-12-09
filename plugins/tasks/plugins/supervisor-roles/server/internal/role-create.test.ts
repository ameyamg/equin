/**
 * createRole and the delete's sub-role refusal against the REAL worktree DB
 * (inside a rolled-back transaction). Needs the `parent_role_id` / `workspace`
 * columns: run after `./equin build`.
 *
 * Run: `./equin test plugins/tasks/plugins/supervisor-roles`.
 */
import { describe, expect, test } from "bun:test";
import { worktreeDbScenario } from "@plugins/database/plugins/db-test-fixture/plugins/worktree-db/server/testing";
import { createRole, deleteRoleReleasing, getSupervisorRole } from "./roles";

let seq = 0;
const uniqueName = (k: string) => `${k} ${Date.now()}-${++seq}`;

describe("createRole", () => {
  test("a sub-role names its parent; the parent cannot be deleted while it has one", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const parent = await createRole({ name: uniqueName("Game") }, tx);
      if (!parent.ok) throw new Error(parent.message);
      const child = await createRole(
        { name: uniqueName("Battle"), parentRoleId: parent.id },
        tx,
      );
      if (!child.ok) throw new Error(child.message);
      const childRow = await getSupervisorRole(child.id, tx);
      const refused = await deleteRoleReleasing(parent.id, tx);
      const childDeleted = await deleteRoleReleasing(child.id, tx);
      const parentDeleted = await deleteRoleReleasing(parent.id, tx);
      return { parent, childRow, refused, childDeleted, parentDeleted };
    });
    const parentId: string | null | undefined = got.childRow?.parentRoleId;
    expect(parentId).toBe(got.parent.ok ? got.parent.id : "");
    expect(got.childRow?.listed).toBe(true);
    expect(got.childRow?.workspace).toBeNull();
    expect(got.refused).toEqual({ kind: "sub-roles", count: 1 });
    expect(got.childDeleted).toBeNull();
    expect(got.parentDeleted).toBeNull();
  });

  test("a taken name (any case) and an unknown parent are refused", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const name = uniqueName("Perf");
      const first = await createRole({ name }, tx);
      const again = await createRole({ name: name.toUpperCase() }, tx);
      const orphan = await createRole(
        {
          name: uniqueName("Orphan"),
          parentRoleId: "srole-1795600000-nope01",
        },
        tx,
      );
      return { first, again, orphan };
    });
    expect(got.first.ok).toBe(true);
    expect(got.again).toEqual({
      ok: false,
      message: expect.stringContaining("already named"),
    });
    expect(got.orphan).toEqual({
      ok: false,
      message: expect.stringContaining("to be the parent"),
    });
  });
});

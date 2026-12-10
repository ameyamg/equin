/**
 * A task's workspace follows its owning role (`writeTaskOwner`, behind
 * setTaskBackgroundSupervisor / route_task / handOffToBacklog), against the REAL
 * worktree DB inside a rolled-back transaction.
 *
 * Run: `./equin test plugins/tasks/plugins/background-supervisors`.
 */
import { describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import {
  worktreeDbScenario,
  type DbExecutor,
} from "@plugins/database/plugins/db-test-fixture/plugins/worktree-db/server/testing";
import { createRole, setTaskBackgroundSupervisor } from "./roles";

let seq = 0;
const uid = (k: string) => `${k}-ow${Date.now()}-${++seq}`;

async function rootTask(tx: DbExecutor): Promise<string> {
  const id = uid("task");
  await tx.execute(sql`
    INSERT INTO tasks (id, cluster_id, title, title_auto, rank, folder_id, created_at, updated_at, mandate_ref, author_kind)
    VALUES (${id}, ${id}, 'T', true, ${id}, NULL, now(), now(), 'interactive', 'human')
  `);
  return id;
}

async function role(tx: DbExecutor, workspace: object | null): Promise<string> {
  const made = await createRole({ name: uid("Role") }, tx);
  if (!made.ok) throw new Error(made.message);
  // Raw: a project the test host has not registered (createRole would
  // refuse it, as it should).
  if (workspace !== null)
    await tx.execute(
      sql`UPDATE background_supervisors SET workspace = ${JSON.stringify(workspace)}::jsonb WHERE id = ${made.id}`,
    );
  return made.id;
}

const rowOf = async (tx: DbExecutor, taskId: string) =>
  (
    await tx.execute(
      sql`SELECT spec FROM tasks_ext_workspace WHERE parent_id = ${taskId}`,
    )
  ).rows.map((r) => r.spec);

describe("a task's workspace follows its owning role", () => {
  test("re-routed: the old role's project goes — cleared for a role with none, the worktree stated for a role naming it", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const none = await role(tx, null);
      const worktree = await role(tx, { kind: "worktree" });
      const task = await rootTask(tx);
      // As the old role's sync left it.
      await tx.execute(sql`
        INSERT INTO tasks_ext_workspace (parent_id, spec) VALUES (${task}, '{"kind":"repo","project":"game"}'::jsonb)
      `);
      await setTaskBackgroundSupervisor(task, none, tx);
      const afterNone = await rowOf(tx, task);
      await setTaskBackgroundSupervisor(task, worktree, tx);
      const afterWorktree = await rowOf(tx, task);
      return { afterNone, afterWorktree };
    });
    expect(got.afterNone).toEqual([]);
    expect(got.afterWorktree).toEqual([{ kind: "worktree" }]);
  });

  test("a role whose project was removed from Settings: refused, naming the role and where to fix it", async () => {
    let message = "";
    await worktreeDbScenario(async (tx) => {
      const gone = await role(tx, { kind: "repo", project: "removed-repo" });
      const task = await rootTask(tx);
      try {
        await setTaskBackgroundSupervisor(task, gone, tx);
      } catch (err) {
        if (!(err instanceof Error)) throw err;
        message = err.message;
      }
    });
    expect(message).toContain('project "removed-repo"');
    expect(message).toContain("removed from Settings → Config → projects");
    expect(message).toMatch(/Background supervisor "Role-ow/);
  });
});

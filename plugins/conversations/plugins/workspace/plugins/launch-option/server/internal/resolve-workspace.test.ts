/**
 * resolveTaskWorkspace against the REAL worktree DB (it walks `tasks.folder_id`
 * and reads `tasks_ext_workspace`), inside a rolled-back transaction.
 *
 * Run: `./equin test plugins/conversations/plugins/workspace/plugins/launch-option`.
 */
import { describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import {
  worktreeDbScenario,
  type DbExecutor,
} from "@plugins/database/plugins/db-test-fixture/plugins/worktree-db/server/testing";
import {
  carryTaskWorkspace,
  getTaskWorkspace,
  resolveTaskWorkspace,
  resolveTaskWorkspaceSource,
  stateTaskWorkspace,
} from "./mutations";

let seq = 0;
const uid = (k: string) => `${k}-ws${Date.now()}-${++seq}`;

async function task(tx: DbExecutor, folderId: string | null): Promise<string> {
  const id = uid("task");
  await tx.execute(sql`
    INSERT INTO tasks (id, cluster_id, title, title_auto, rank, folder_id, created_at, updated_at, mandate_ref, author_kind)
    VALUES (${id}, ${folderId ?? id}, 'T', true, ${id}, ${folderId}, now(), now(), ${folderId === null ? "interactive" : null}, 'human')
  `);
  return id;
}

async function state(tx: DbExecutor, taskId: string, spec: object) {
  await tx.execute(sql`
    INSERT INTO tasks_ext_workspace (parent_id, spec) VALUES (${taskId}, ${JSON.stringify(spec)}::jsonb)
  `);
}

describe("resolveTaskWorkspace", () => {
  test("a task deep in a repo tree runs in the nearest repo; a scratch parent is skipped", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const mid = await task(tx, root);
      const leaf = await task(tx, mid);
      const other = await task(tx, null);
      await state(tx, root, { kind: "repo", project: "game" });
      await state(tx, mid, { kind: "scratch", profile: "p", input: {} });
      return {
        leaf: await resolveTaskWorkspace(leaf, tx),
        mid: await resolveTaskWorkspace(mid, tx),
        other: await resolveTaskWorkspace(other, tx),
      };
    });
    expect(got.leaf).toEqual({ kind: "repo", project: "game" });
    expect(got.mid).toEqual({ kind: "scratch", profile: "p", input: {} });
    expect(got.other).toEqual({ kind: "worktree" });
  });

  test("the source: inherited from the nearest repo ancestor; a stated worktree opts out", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const child = await task(tx, root);
      const optedOut = await task(tx, root);
      await state(tx, root, { kind: "repo", project: "game" });
      await stateTaskWorkspace(optedOut, { kind: "worktree" }, tx);
      return {
        root: await resolveTaskWorkspaceSource(root, tx),
        child: await resolveTaskWorkspaceSource(child, tx),
        optedOut: await resolveTaskWorkspaceSource(optedOut, tx),
        ids: { root },
      };
    });
    expect(got.root).toEqual({
      spec: { kind: "repo", project: "game" },
      inheritedFrom: null,
      followedAncestor: null,
    });
    expect(got.child).toEqual({
      spec: { kind: "repo", project: "game" },
      inheritedFrom: got.ids.root,
      followedAncestor: got.ids.root,
    });
    expect(got.optedOut).toEqual({
      spec: { kind: "worktree" },
      inheritedFrom: null,
      followedAncestor: got.ids.root,
    });
  });

  test("an opted-out task's grandchild stays out: a stated worktree stops the walk", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const optedOut = await task(tx, root);
      const child = await task(tx, optedOut);
      const grandchild = await task(tx, child);
      await state(tx, root, { kind: "repo", project: "game" });
      await stateTaskWorkspace(optedOut, { kind: "worktree" }, tx);
      return {
        grandchild: await resolveTaskWorkspaceSource(grandchild, tx),
        optedOut,
      };
    });
    expect(got.grandchild).toEqual({
      spec: { kind: "worktree" },
      inheritedFrom: got.optedOut,
      followedAncestor: got.optedOut,
    });
  });
});

describe("carryTaskWorkspace", () => {
  test("carries the RESOLVED spec: an inherited repo is written on a successor elsewhere", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const from = await task(tx, root);
      const successor = await task(tx, null);
      await state(tx, root, { kind: "repo", project: "game" });
      await carryTaskWorkspace(from, successor, tx);
      return getTaskWorkspace(successor, tx);
    });
    expect(got).toEqual({ kind: "repo", project: "game" });
  });

  test("a worktree run is written explicitly only where the successor would inherit a repo", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const repoRoot = await task(tx, null);
      await state(tx, repoRoot, { kind: "repo", project: "game" });
      const from = await task(tx, null);
      const underRepo = await task(tx, repoRoot);
      const atRoot = await task(tx, null);
      await state(tx, atRoot, { kind: "repo", project: "tools" });
      await carryTaskWorkspace(from, underRepo, tx);
      await carryTaskWorkspace(from, atRoot, tx);
      const rowOf = async (id: string) =>
        (
          await tx.execute(
            sql`SELECT spec FROM tasks_ext_workspace WHERE parent_id = ${id}`,
          )
        ).rows.map((r) => r.spec);
      return {
        underRepo: await resolveTaskWorkspace(underRepo, tx),
        underRepoRow: await rowOf(underRepo),
        atRootRow: await rowOf(atRoot),
      };
    });
    expect(got.underRepo).toEqual({ kind: "worktree" });
    expect(got.underRepoRow).toEqual([{ kind: "worktree" }]);
    // No ancestor to inherit: the successor's stale row is cleared, not kept.
    expect(got.atRootRow).toEqual([]);
  });
});

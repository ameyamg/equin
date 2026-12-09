import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "bun";
import {
  ensureAttemptCheckout,
  externalCheckoutState,
  removeCheckout,
} from "@plugins/infra/plugins/worktree/server";
import { attemptIdKind } from "@plugins/tasks/plugins/task-ids/core";
import { readUnlanded } from "./unlanded";

const ATT = attemptIdKind.parse("att-1796000000-abc123");

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync(["git", "-C", cwd, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString().trim();
}

let dir: string;
let project: string;
let root: string;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "repo-checkout-")));
  project = join(dir, "project");
  git(dir, "init", "-q", "-b", "main", project);
  await writeFile(join(project, "a.txt"), "a\n");
  git(project, "add", "-A");
  git(
    project,
    "-c",
    "user.email=t@e.st",
    "-c",
    "user.name=T",
    "commit",
    "-q",
    "-m",
    "init",
  );
  root = join(dir, "repo-workspaces");
  await mkdir(root);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("an external repository's attempt checkout: made on its branch from main, idempotent, removed", async () => {
  const wt = join(root, ATT);
  const first = await ensureAttemptCheckout(project, ATT, wt, () => {});
  expect(first.source).toBe("fresh");
  expect(git(wt, "symbolic-ref", "--short", "HEAD")).toBe(`claude-web/${ATT}`);
  expect(await Bun.file(join(wt, "a.txt")).text()).toBe("a\n");
  expect(await externalCheckoutState(project, wt)).toBe("complete");
  expect(await readUnlanded(wt)).toEqual({ kind: "none" });

  // A retry finds it in place.
  expect((await ensureAttemptCheckout(project, ATT, wt, () => {})).source).toBe(
    "existing",
  );

  expect(await removeCheckout(project, { root, attemptId: ATT })).toBe(
    "removed",
  );
  expect(await externalCheckoutState(project, wt)).toBe("absent");
  // The branch is kept, and nothing of the checkout is registered any more.
  expect(git(project, "branch", "--list", `claude-web/${ATT}`)).toContain(
    `claude-web/${ATT}`,
  );
  expect(git(project, "worktree", "list", "--porcelain")).not.toContain(wt);
});

test("unlanded work keeps each porcelain line whole, the first one's leading status column included", async () => {
  const wt = join(root, ATT);
  await ensureAttemptCheckout(project, ATT, wt, () => {});
  await writeFile(join(wt, "a.txt"), "changed\n");
  await writeFile(join(wt, "new.txt"), "new\n");
  expect(await readUnlanded(wt)).toEqual({
    kind: "unlanded",
    uncommitted: [" M a.txt", "?? new.txt"],
    ahead: 0,
  });
});

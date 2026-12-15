import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asAppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { mainWorkingTreeSync } from "./checkout-admin-dir";

const dir = mkdtempSync(join(tmpdir(), "checkout-admin-dir-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A repo at `<dir>/repo` and a linked worktree of it at `at`, laid out as git does. */
function linked(at: string, name: string, commondir = "../.."): string {
  const repo = join(dir, "repo");
  const gitDir = join(repo, ".git", "worktrees", name);
  mkdirSync(gitDir, { recursive: true });
  writeFileSync(join(gitDir, "commondir"), `${commondir}\n`);
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, ".git"), `gitdir: ${gitDir}\n`);
  return repo;
}

describe("mainWorkingTreeSync", () => {
  test("the main checkout is its own answer", () => {
    const repo = join(dir, "repo");
    mkdirSync(join(repo, ".git"), { recursive: true });
    expect(mainWorkingTreeSync(asAppPath(repo))).toBe(asAppPath(repo));
  });

  test("a linked checkout outside the repo (a main slot) answers the repo, not itself", () => {
    const slot = join(dir, "services", "main-slots", "slot-1");
    const repo = linked(slot, "slot-abc");
    expect(mainWorkingTreeSync(asAppPath(slot))).toBe(asAppPath(repo));
  });

  test("an agent worktree answers the repo", () => {
    const wt = join(dir, "repo", ".claude", "worktrees", "att-1");
    const repo = linked(wt, "att-1");
    expect(mainWorkingTreeSync(asAppPath(wt))).toBe(asAppPath(repo));
  });

  test("no git files (a compiled release) answers null", () => {
    const plain = join(dir, "plain");
    mkdirSync(plain, { recursive: true });
    expect(mainWorkingTreeSync(asAppPath(plain))).toBeNull();
  });

  test("a common dir that is not a checkout's .git (a bare repo) answers null", () => {
    const bare = join(dir, "bare.git");
    const gitDir = join(bare, "worktrees", "w");
    mkdirSync(gitDir, { recursive: true });
    writeFileSync(join(gitDir, "commondir"), "../..\n");
    const wt = join(dir, "bare-wt");
    mkdirSync(wt, { recursive: true });
    writeFileSync(join(wt, ".git"), `gitdir: ${gitDir}\n`);
    expect(mainWorkingTreeSync(asAppPath(wt))).toBeNull();
  });

  test("a .git file naming a git dir with no commondir (--separate-git-dir) is its own main working tree", () => {
    const gitDir = join(dir, "separate-gitdir");
    mkdirSync(gitDir, { recursive: true });
    const wt = join(dir, "separate");
    mkdirSync(wt, { recursive: true });
    writeFileSync(join(wt, ".git"), `gitdir: ${gitDir}\n`);
    expect(mainWorkingTreeSync(asAppPath(wt))).toBe(asAppPath(wt));
  });

  test("a relative gitdir is read against the checkout", () => {
    const repo = join(dir, "rel-repo");
    const gitDir = join(repo, ".git", "worktrees", "w");
    mkdirSync(gitDir, { recursive: true });
    writeFileSync(join(gitDir, "commondir"), "../..\n");
    const wt = join(repo, "nested", "w");
    mkdirSync(wt, { recursive: true });
    writeFileSync(join(wt, ".git"), "gitdir: ../../.git/worktrees/w\n");
    expect(mainWorkingTreeSync(asAppPath(wt))).toBe(asAppPath(repo));
  });
});

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asAppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { LEGACY_IDS } from "@plugins/framework/plugins/product-name/core";
import { MAIN_SLOT_STAMP } from "@plugins/infra/plugins/git/plugins/main-slots/plugins/boot-lease/core";
import { mainCheckoutsSync, mainWorkingTreeSync } from "./checkout-admin-dir";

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

describe("mainCheckoutsSync", () => {
  /** A repo with an agent worktree and two linked checkouts, one stamped a main slot. */
  function family(): { repo: string; wt: string; slot: string; other: string } {
    const repo = join(dir, "family");
    mkdirSync(join(repo, ".git"), { recursive: true });
    const add = (at: string, name: string, stamped: boolean) => {
      const gitDir = join(repo, ".git", "worktrees", name);
      mkdirSync(gitDir, { recursive: true });
      writeFileSync(join(gitDir, "commondir"), "../..\n");
      writeFileSync(join(gitDir, "gitdir"), `${join(at, ".git")}\n`);
      mkdirSync(at, { recursive: true });
      writeFileSync(join(at, ".git"), `gitdir: ${gitDir}\n`);
      if (stamped) {
        mkdirSync(join(gitDir, LEGACY_IDS.gitLockDir), { recursive: true });
        writeFileSync(
          join(gitDir, LEGACY_IDS.gitLockDir, MAIN_SLOT_STAMP),
          "{}\n",
        );
      }
      return at;
    };
    return {
      repo,
      wt: add(join(repo, ".claude", "worktrees", "att-1"), "att-1", false),
      slot: add(join(dir, "services", "main-slots", "slot-7"), "slot-x", true),
      other: add(join(dir, "elsewhere"), "other", false),
    };
  }

  test("the repo's checkout and every stamped slot, from any checkout of it", () => {
    const { repo, wt, slot } = family();
    const expected = [asAppPath(repo), asAppPath(slot)];
    expect(mainCheckoutsSync(asAppPath(repo))).toEqual(expected);
    expect(mainCheckoutsSync(asAppPath(wt))).toEqual(expected);
    expect(mainCheckoutsSync(asAppPath(slot))).toEqual(expected);
  });

  test("a stamped registry entry with no gitdir (half-removed) names no checkout", () => {
    const { repo, slot } = family();
    const half = join(repo, ".git", "worktrees", "half");
    mkdirSync(join(half, LEGACY_IDS.gitLockDir), { recursive: true });
    writeFileSync(join(half, LEGACY_IDS.gitLockDir, MAIN_SLOT_STAMP), "{}\n");
    expect(mainCheckoutsSync(asAppPath(repo))).toEqual([
      asAppPath(repo),
      asAppPath(slot),
    ]);
  });

  test("no git files answers none", () => {
    const plain = join(dir, "plain-family");
    mkdirSync(plain, { recursive: true });
    expect(mainCheckoutsSync(asAppPath(plain))).toEqual([]);
  });
});

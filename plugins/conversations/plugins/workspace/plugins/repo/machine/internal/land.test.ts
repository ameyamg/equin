import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "bun";
import { readProjectFile } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/machine";
import { land, type LandCheck, type LandRequest } from "./land";
import { readUnlanded } from "./unlanded";

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync(["git", "-C", cwd, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (r.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
  }
  return r.stdout.toString().trim();
}

let dir: string;
let project: string;

/** A project with `main`, a check script (`check.sh`, passing) and its project file. */
async function makeProject(): Promise<void> {
  project = join(dir, "project");
  git(dir, "init", "-q", "-b", "main", project);
  git(project, "config", "user.email", "test@example.com");
  git(project, "config", "user.name", "Test");
  await Bun.write(join(project, "check.sh"), "exit 0\n");
  await Bun.write(
    join(project, ".equin/project.json"),
    JSON.stringify({ check: "sh check.sh" }),
  );
  await Bun.write(join(project, "a.txt"), "a\n");
  git(project, "add", "-A");
  git(project, "commit", "-q", "-m", "init");
}

/** An attempt's checkout of the project, as `ensureAttemptCheckout` makes it. */
function checkout(attemptId: string): string {
  const wt = join(dir, attemptId);
  git(
    project,
    "worktree",
    "add",
    "-q",
    "-b",
    `claude-web/${attemptId}`,
    wt,
    "main",
  );
  return wt;
}

/**
 * The project's `check`, run directly in the checkout (the land tool runs it
 * through the project runner, which needs a backend): the manifest read the
 * runner reads, the command's output as a failure's reason.
 */
async function directCheck(wt: string): Promise<LandCheck> {
  const file = await readProjectFile(wt);
  if (file.kind !== "ok") return { kind: "refused", reason: file.kind };
  const check = file.manifest.commands.check;
  if (check === undefined) return { kind: "refused", reason: "no check" };
  const r = spawnSync([...check.argv], {
    cwd: wt,
    stdout: "pipe",
    stderr: "pipe",
  });
  return r.exitCode === 0
    ? { kind: "passed", runId: null }
    : {
        kind: "refused",
        reason: `check failed: ${r.stdout.toString()}${r.stderr.toString()}`,
      };
}

function request(
  wt: string,
  attemptId: string,
  message = "Add a thing",
): LandRequest {
  return {
    checkout: wt,
    projectPath: project,
    message,
    conversationId: `conv-${attemptId}`,
    attemptId,
    lockFile: join(dir, "locks", "project.lock"),
    check: directCheck,
  };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "repo-land-"));
  await makeProject();
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("land", () => {
  test("lands uncommitted and committed work as one commit, with trailers, and fast-forwards main", async () => {
    const wt = checkout("att-1");
    await writeFile(join(wt, "b.txt"), "b\n");
    git(wt, "add", "-A");
    git(wt, "commit", "-q", "-m", "wip 1");
    await writeFile(join(wt, "c.txt"), "c\n");

    const outcome = await land(request(wt, "att-1", "Add b and c\n\nWhy."));
    expect(outcome.kind).toBe("landed");
    if (outcome.kind !== "landed") return;
    expect(git(project, "rev-parse", "main")).toBe(outcome.sha);
    // The project's own checkout has the files: main was fast-forwarded there.
    expect(await Bun.file(join(project, "c.txt")).text()).toBe("c\n");
    expect(git(project, "rev-list", "--count", "main")).toBe("2");
    const body = git(project, "log", "-1", "--format=%B");
    expect(body).toContain("Add b and c");
    expect(body).toContain("Equin-Conversation: conv-att-1");
    expect(body).toContain("Equin-Attempt: att-1");
    expect(await readUnlanded(wt)).toEqual({ kind: "none" });
  });

  test("refuses an empty change", async () => {
    const wt = checkout("att-1");
    const outcome = await land(request(wt, "att-1"));
    expect(outcome).toMatchObject({ kind: "refused" });
    expect(outcome.kind === "refused" && outcome.reason).toContain(
      "Nothing to land",
    );
  });

  test("a conflict aborts the rebase, keeps the work, and names the file", async () => {
    const wt = checkout("att-1");
    await writeFile(join(wt, "a.txt"), "mine\n");
    // main moves under it, touching the same line.
    await writeFile(join(project, "a.txt"), "theirs\n");
    git(project, "commit", "-q", "-am", "theirs");

    const outcome = await land(request(wt, "att-1"));
    expect(outcome.kind).toBe("refused");
    expect(outcome.kind === "refused" && outcome.reason).toContain("a.txt");
    // Not mid-rebase, and the work is the one commit on the branch.
    expect(git(wt, "symbolic-ref", "--short", "HEAD")).toBe("claude-web/att-1");
    expect(await Bun.file(join(wt, "a.txt")).text()).toBe("mine\n");
    expect(git(project, "log", "-1", "--format=%s", "main")).toBe("theirs");
  });

  test("a failing check refuses with its output; main does not move", async () => {
    const wt = checkout("att-1");
    await writeFile(join(wt, "check.sh"), "echo broken-thing; exit 3\n");
    const before = git(project, "rev-parse", "main");
    const outcome = await land(request(wt, "att-1"));
    expect(outcome.kind).toBe("refused");
    expect(outcome.kind === "refused" && outcome.reason).toContain(
      "broken-thing",
    );
    expect(git(project, "rev-parse", "main")).toBe(before);
  });

  test("what the check writes lands in the commit; gitignored output stays out; the checkout is clean", async () => {
    const wt = checkout("att-1");
    await writeFile(join(wt, ".gitignore"), ".cache/\n");
    await writeFile(
      join(wt, "check.sh"),
      "echo uid > script.gd.uid; mkdir -p .cache; echo x > .cache/import\n",
    );
    await writeFile(join(wt, "script.gd"), "extends Node\n");

    const outcome = await land(request(wt, "att-1"));
    expect(outcome.kind).toBe("landed");
    if (outcome.kind !== "landed") return;
    expect(git(project, "rev-parse", "main")).toBe(outcome.sha);
    expect(git(project, "rev-list", "--count", "main")).toBe("2");
    const files = git(project, "show", "--name-only", "--format=", "main");
    expect(files.split("\n")).toContain("script.gd.uid");
    expect(files).not.toContain(".cache");
    expect(git(project, "log", "-1", "--format=%B", "main")).toContain(
      "Equin-Attempt: att-1",
    );
    expect(await readUnlanded(wt)).toEqual({ kind: "none" });
  });

  test("refuses when the project's checkout is dirty, or not on main", async () => {
    const wt = checkout("att-1");
    await writeFile(join(wt, "b.txt"), "b\n");
    await writeFile(join(project, "a.txt"), "edited by hand\n");
    const dirty = await land(request(wt, "att-1"));
    expect(dirty.kind === "refused" && dirty.reason).toContain("uncommitted");

    git(project, "checkout", "-q", "-f", "main");
    git(project, "switch", "-q", "-c", "elsewhere");
    const offMain = await land(request(wt, "att-1"));
    expect(offMain.kind === "refused" && offMain.reason).toContain(
      "not on main",
    );
    expect(git(project, "rev-list", "--count", "main")).toBe("1");
  });

  test("two lands onto one project serialize: both land, the second rebased onto the first", async () => {
    const one = checkout("att-1");
    const two = checkout("att-2");
    await writeFile(join(one, "one.txt"), "1\n");
    await writeFile(join(two, "two.txt"), "2\n");
    const [a, b] = await Promise.all([
      land(request(one, "att-1", "One")),
      land(request(two, "att-2", "Two")),
    ]);
    expect(a.kind).toBe("landed");
    expect(b.kind).toBe("landed");
    expect(git(project, "rev-list", "--count", "main")).toBe("3");
    expect(await Bun.file(join(project, "one.txt")).exists()).toBe(true);
    expect(await Bun.file(join(project, "two.txt")).exists()).toBe(true);
  });
});

describe("readUnlanded", () => {
  test("uncommitted, untracked and unlanded commits all count", async () => {
    const wt = checkout("att-1");
    expect(await readUnlanded(wt)).toEqual({ kind: "none" });
    await writeFile(join(wt, "new.txt"), "x\n");
    expect(await readUnlanded(wt)).toMatchObject({
      kind: "unlanded",
      ahead: 0,
    });
    git(wt, "add", "-A");
    git(wt, "commit", "-q", "-m", "x");
    expect(await readUnlanded(wt)).toEqual({
      kind: "unlanded",
      uncommitted: [],
      ahead: 1,
    });
  });
});

import { afterAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isWithin, realTargetSync } from "./real-path";

// tmpdir() is itself under a symlink on macOS (/var → /private/var), so the
// real form is taken once and compared against.
const base = mkdtempSync(join(tmpdir(), "guards-real-path-"));
const real = realpathSync(base);
mkdirSync(join(base, "dir/sub"), { recursive: true });
symlinkSync(join(base, "dir"), join(base, "link"));
symlinkSync("dir", join(base, "rel-link"));
mkdirSync(join(base, "locked/sub"), { recursive: true });
chmodSync(join(base, "locked"), 0o000);
afterAll(() => {
  chmodSync(join(base, "locked"), 0o755);
  rmSync(base, { recursive: true, force: true });
});

describe("realTargetSync", () => {
  test("an existing path is its real path", () => {
    expect(realTargetSync(join(base, "dir/sub"))).toBe(join(real, "dir/sub"));
  });

  test("a path through a symlink lands at the link's target", () => {
    expect(realTargetSync(join(base, "link/sub"))).toBe(join(real, "dir/sub"));
    expect(realTargetSync(join(base, "rel-link/sub"))).toBe(
      join(real, "dir/sub"),
    );
  });

  test("a part that does not exist yet is appended to its real ancestor", () => {
    expect(realTargetSync(join(base, "link/new/deeper/f.txt"))).toBe(
      join(real, "dir/new/deeper/f.txt"),
    );
  });

  test("an existing symlink resolves through it (fail-closed)", () => {
    expect(realTargetSync(join(base, "link"))).toBe(join(real, "dir"));
  });

  test("a path below a directory it may not search is judged as spelled from there", () => {
    // EACCES here; a macOS privacy-protected folder (~/Downloads) answers
    // EPERM the same way — neither may crash the guard.
    expect(realTargetSync(join(base, "locked/sub/f.txt"))).toBe(
      join(real, "locked/sub/f.txt"),
    );
  });

  test("a path with no existing ancestor but / is kept as spelled", () => {
    expect(realTargetSync("/no-such-root-xyz/a/b")).toBe(
      "/no-such-root-xyz/a/b",
    );
  });
});

describe("isWithin", () => {
  test("the dir itself and below it, never a sibling sharing its prefix", () => {
    expect(isWithin("/a/b", "/a/b")).toBe(true);
    expect(isWithin("/a/b/c", "/a/b")).toBe(true);
    expect(isWithin("/a/bc", "/a/b")).toBe(false);
    expect(isWithin("/x", "/")).toBe(true);
  });
});

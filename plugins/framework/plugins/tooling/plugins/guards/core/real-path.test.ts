import { afterAll, describe, expect, test } from "bun:test";
import {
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
afterAll(() => rmSync(base, { recursive: true, force: true }));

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

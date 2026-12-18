import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOME_DIR } from "@plugins/infra/plugins/paths/plugins/data-root-layout/core";
import { arg } from "./args";

const savedArgv = process.argv;
const roots: string[] = [];

afterEach(() => {
  process.argv = savedArgv;
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function scratch(): string {
  const r = mkdtempSync(join(tmpdir(), "e2e-args-"));
  roots.push(r);
  return r;
}

describe("arg('out')", () => {
  test("creates the directory a given --out prefix sits in", () => {
    const dir = join(scratch(), "missing", "deeper");
    process.argv = ["bun", "script.ts", "--out", join(dir, "dark")];
    expect(arg("out", "/tmp/fallback")).toBe(join(dir, "dark"));
    expect(existsSync(dir)).toBe(true);
    expect(existsSync(join(dir, "dark"))).toBe(false);
  });

  test("inline spelling too", () => {
    const dir = join(scratch(), "inline");
    process.argv = ["bun", "script.ts", `--out=${join(dir, "x")}`];
    arg("out");
    expect(existsSync(dir)).toBe(true);
  });

  test("a script's own fallback is left alone", () => {
    const dir = join(scratch(), "fallback-dir");
    process.argv = ["bun", "script.ts"];
    expect(arg("out", join(dir, "x"))).toBe(join(dir, "x"));
    expect(existsSync(dir)).toBe(false);
  });

  test("other flags create nothing", () => {
    const dir = join(scratch(), "not-out");
    process.argv = ["bun", "script.ts", "--path", join(dir, "x")];
    arg("path");
    expect(existsSync(dir)).toBe(false);
  });
});

test("arg('out') expands an unexpanded ~, making no ./~ directory", () => {
  // `~/x` sits directly in the home directory, which exists: nothing is made.
  process.argv = ["bun", "script.ts", "--out=~/x"];
  expect(arg("out")).toBe(join(HOME_DIR, "x"));
  expect(existsSync(join(process.cwd(), "~"))).toBe(false);
});

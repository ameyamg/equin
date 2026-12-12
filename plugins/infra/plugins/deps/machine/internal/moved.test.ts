import { describe, expect, test } from "bun:test";
import { declaredDeps } from "../../deps";
import { depsMovedBy, identityHoldable } from "./moved";

async function movedIds(...paths: string[]): Promise<string[]> {
  return depsMovedBy(await declaredDeps(), paths)
    .map((d) => d.id)
    .sort();
}

describe("depsMovedBy, over the declared set", () => {
  test("a file outside every identity moves nothing", async () => {
    expect(await movedIds("README.md", "plugins/apps/CLAUDE.md")).toEqual([]);
  });

  test("bun.lock moves the package copies", async () => {
    const moved = await movedIds("bun.lock");
    expect(moved).toContain("postgres-binaries");
    expect(moved).toContain("pgbouncer-binary");
    expect(moved).not.toContain("gateway-binary");
  });

  test("an identity derived on every read is never held, so never named", async () => {
    const chromium = (await declaredDeps()).find((d) => d.id === "chromium");
    expect(chromium && identityHoldable(chromium)).toBe(false);
    expect(await movedIds("bun.lock")).not.toContain("chromium");
  });

  test("a directory moved or removed whole is heard by its own path", async () => {
    // Under a ** glob's fixed directory, and an ancestor of it.
    expect(await movedIds("gateway/internal")).toEqual(["gateway-binary"]);
    expect(await movedIds("gateway")).toEqual(["gateway-binary"]);
    expect(await movedIds("plugins/packages/plugins/spawn-disclaim")).toEqual([
      "disclaim-exec",
    ]);
    // A sibling directory is not.
    expect(await movedIds("plugins/packages/plugins/spawn-priority")).toEqual(
      [],
    );
  });

  test("a build input moves only its build, at any depth of a ** glob", async () => {
    expect(await movedIds("gateway/main.go")).toEqual(["gateway-binary"]);
    expect(await movedIds("gateway/internal/proxy/proxy.go")).toEqual([
      "gateway-binary",
    ]);
    // `*` does not cross a directory: go.mod is named on its own.
    expect(await movedIds("gateway/go.mod")).toEqual(["gateway-binary"]);
  });

  test("the mise toolchain moves every build and python env, no download", async () => {
    const declared = await declaredDeps();
    const moved = new Set(await movedIds("mise.lock"));
    for (const dep of declared) {
      const kind = dep.source.kind;
      if (kind === "build" || kind === "python") {
        expect(moved.has(dep.id)).toBe(true);
      }
      if (kind === "download") expect(moved.has(dep.id)).toBe(false);
    }
  });

  test("a python project's lock moves its env", async () => {
    const python = (await declaredDeps()).filter(
      (d) => d.source.kind === "python",
    );
    expect(python.length).toBeGreaterThan(0);
    for (const dep of python) {
      const project = (dep.source as { project?: string }).project;
      expect(await movedIds(`${project}/uv.lock`)).toEqual([dep.id]);
    }
  });
});

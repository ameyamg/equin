import { describe, expect, test } from "bun:test";
import { commandLine, parseProjectFile } from "./project-file";

describe("parseProjectFile", () => {
  test("v1 still parses: its check runs through /bin/sh -c, as it always did", () => {
    const r = parseProjectFile(
      JSON.stringify({ check: "scripts/check.sh --fast" }),
    );
    expect(r).toEqual({
      kind: "ok",
      manifest: {
        version: 1,
        commands: {
          check: {
            argv: ["/bin/sh", "-c", "scripts/check.sh --fast"],
            units: 1,
            timeoutMinutes: 20,
          },
        },
        app: null,
      },
    });
  });

  test("v2: a path, an argv and a full declaration normalize to argv + bounds", () => {
    const r = parseProjectFile(
      JSON.stringify({
        commands: {
          check: "scripts/check.sh",
          test: ["godot", "--headless", "-s", "run tests.gd"],
          "export-web": {
            argv: ["scripts/export.sh"],
            units: 2,
            timeoutMinutes: 45,
          },
        },
        $schema: "ignored",
      }),
    );
    if (r.kind !== "ok") throw new Error(r.reason);
    expect(r.manifest.version).toBe(2);
    expect(r.manifest.commands).toEqual({
      check: { argv: ["scripts/check.sh"], units: 1, timeoutMinutes: 20 },
      test: {
        argv: ["godot", "--headless", "-s", "run tests.gd"],
        units: 1,
        timeoutMinutes: 20,
      },
      "export-web": {
        argv: ["scripts/export.sh"],
        units: 2,
        timeoutMinutes: 45,
      },
    });
    expect(commandLine(r.manifest.commands.test!)).toBe(
      'godot --headless -s "run tests.gd"',
    );
  });

  test("refuses what is not a manifest, saying why", () => {
    expect(parseProjectFile("{").kind).toBe("invalid");
    expect(parseProjectFile(JSON.stringify({ check: "" })).kind).toBe(
      "invalid",
    );
    expect(
      parseProjectFile(JSON.stringify({ check: "x", extra: 1 })).kind,
    ).toBe("invalid");
    expect(
      parseProjectFile(JSON.stringify({ commands: { Check: ["x"] } })).kind,
    ).toBe("invalid");
    expect(
      parseProjectFile(JSON.stringify({ commands: { check: [] } })).kind,
    ).toBe("invalid");
    expect(
      parseProjectFile(
        JSON.stringify({ commands: { check: { argv: ["x"], units: 9 } } }),
      ).kind,
    ).toBe("invalid");
  });

  test("app: its build names a declared command, and it may come alone", () => {
    const r = parseProjectFile(
      JSON.stringify({
        commands: { build: ["scripts/export_web.sh"] },
        app: {
          name: "Game",
          icon: "stadia_controller",
          dir: "build/web",
          build: "build",
        },
      }),
    );
    if (r.kind !== "ok") throw new Error(r.reason);
    expect(r.manifest.app).toEqual({
      name: "Game",
      icon: "stadia_controller",
      dir: "build/web",
      build: "build",
    });
    const alone = parseProjectFile(JSON.stringify({ app: { dir: "web" } }));
    if (alone.kind !== "ok") throw new Error(alone.reason);
    expect(alone.manifest).toEqual({
      version: 2,
      commands: {},
      app: { dir: "web" },
    });
  });

  test("refuses an app that does not hold together, naming the field", () => {
    const undeclared = parseProjectFile(
      JSON.stringify({
        commands: { check: ["x"] },
        app: { dir: "build/web", build: "scripts/export_web.sh" },
      }),
    );
    expect(undeclared.kind).toBe("invalid");
    if (undeclared.kind === "invalid")
      expect(undeclared.reason).toContain("app.build");
    const undeclaredName = parseProjectFile(
      JSON.stringify({
        commands: { check: ["x"] },
        app: { dir: "build/web", build: "export" },
      }),
    );
    expect(undeclaredName.kind).toBe("invalid");
    if (undeclaredName.kind === "invalid")
      expect(undeclaredName.reason).toContain('"export" is not declared');
    for (const dir of [".", "../x", ".git", "a//b"])
      expect(parseProjectFile(JSON.stringify({ app: { dir } })).kind).toBe(
        "invalid",
      );
    // A v1 check beside an app would be dropped: refused, saying so.
    const mixed = parseProjectFile(
      JSON.stringify({ check: "scripts/check.sh", app: { dir: "web" } }),
    );
    expect(mixed.kind).toBe("invalid");
    if (mixed.kind === "invalid")
      expect(mixed.reason).toContain("commands.check");
  });
});

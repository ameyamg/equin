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
        app: { kind: "godot" },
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
});

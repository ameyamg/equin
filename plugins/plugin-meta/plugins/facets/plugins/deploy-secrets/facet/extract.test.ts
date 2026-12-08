import { describe, expect, test } from "bun:test";
import { extractDeploySecrets } from "./extract";

describe("extractDeploySecrets", () => {
  test("reads each call's static key and description", () => {
    const src = `
      import { defineDeploySecret } from "@plugins/apps/plugins/deploy/plugins/deploy-secrets/core";
      // defineDeploySecret({ key: "IN_A_COMMENT", description: "no" })
      export const RESEND_API_KEY = defineDeploySecret({
        key: "RESEND_API_KEY",
        description: "Sends the contact form's notification emails.",
      });
      export const OTHER = defineDeploySecret({ description: 'Second one.', key: 'OTHER_KEY', optional: true });
    `;
    expect(extractDeploySecrets(src, "core/internal/secrets.ts")).toEqual([
      {
        key: "RESEND_API_KEY",
        description: "Sends the contact form's notification emails.",
        optional: false,
        target: "app",
        file: "core/internal/secrets.ts",
      },
      {
        key: "OTHER_KEY",
        description: "Second one.",
        optional: true,
        target: "app",
        file: "core/internal/secrets.ts",
      },
    ]);
  });

  test("reads a box secret's for, and refuses any other value", () => {
    const box = `defineDeploySecret({ key: "PRO", description: "d", optional: true, for: "box" })`;
    expect(extractDeploySecrets(box, "core/a.ts")).toEqual([
      {
        key: "PRO",
        description: "d",
        optional: true,
        target: "box",
        file: "core/a.ts",
      },
    ]);
    expect(() =>
      extractDeploySecrets(
        `defineDeploySecret({ key: "K", description: "d", for: "app" })`,
        "core/a.ts",
      ),
    ).toThrow(/core\/a\.ts:1.*`for`/);
    expect(() =>
      extractDeploySecrets(
        `defineDeploySecret({ key: "K", description: "d", for: TARGET })`,
        "core/a.ts",
      ),
    ).toThrow(/TARGET/);
  });

  test("skips the factory's own definition", () => {
    const src = `export function defineDeploySecret(spec: { key: string }): DeploySecret { return x; }`;
    expect(extractDeploySecrets(src, "core/internal/declare.ts")).toEqual([]);
  });

  test("a declaration it cannot read statically throws, naming the line", () => {
    expect(() =>
      extractDeploySecrets(
        `\nconst A = defineDeploySecret(spec);`,
        "core/a.ts",
      ),
    ).toThrow("core/a.ts:2");
    expect(() =>
      extractDeploySecrets(
        `defineDeploySecret({ key: PREFIX + "_KEY", description: "x" })`,
        "core/b.ts",
      ),
    ).toThrow("`key` must be a static");
  });
});

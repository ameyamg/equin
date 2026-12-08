import { describe, expect, test } from "bun:test";
import { varDeclarations } from "./scan";

describe("varDeclarations", () => {
  test("reads a self var, a subtree var with its why, and a family", () => {
    const src = [
      `const a = defineScriptVar({ name: "--sheet-offset", reach: "self" });`,
      `const b = defineScriptVar({`,
      `  name: "--h",`,
      `  reach: "subtree",`,
      `  why: "the scene's pieces read its progress",`,
      `});`,
      `const c = defineScriptVarFamily({ prefix: "--slot-w-", reach: "self" });`,
    ].join("\n");
    expect(
      varDeclarations(src).map((d) => (d.ok ? [d.name, d.reach] : d.problem)),
    ).toEqual([
      ["--sheet-offset", "self"],
      ["--h", "subtree"],
      ["--slot-w-*", "self"],
    ]);
  });

  test("refuses a non-literal name and a subtree var without a why", () => {
    const src = [
      `defineScriptVar({ name: NAME, reach: "self" });`,
      `defineScriptVar({ name: "--x", reach: "subtree" });`,
    ].join("\n");
    expect(varDeclarations(src).map((d) => d.ok)).toEqual([false, false]);
  });

  test("skips a call named inside a string", () => {
    expect(
      varDeclarations(
        [
          `const d = "see defineScriptVar({ name, reach: \\"self\\" })";`,
          `const e = 'see defineScriptVar({ name, reach: "self" })';`,
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  test("skips the definition and comment lines", () => {
    const src = [
      `export function defineScriptVar(declaration) {}`,
      `// defineScriptVar({ name: "--x", reach: "self" })`,
    ].join("\n");
    expect(varDeclarations(src)).toEqual([]);
  });
});

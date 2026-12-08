import { describe, expect, test } from "bun:test";
import {
  scriptVarsBlockOf,
  scriptVarsCss,
  SCRIPT_VARS_BEGIN,
  varDeclarations,
} from "./scan";

describe("varDeclarations", () => {
  test("reads a self var, a subtree var with its why, and a family", () => {
    const src = [
      `const a = defineScriptVar({ name: "--sheet-offset", reach: "self" });`,
      `const b = defineScriptVar({`,
      `  name: "--h",`,
      `  reach: "subtree",`,
      `  why: "the scene's pieces read its progress",`,
      `});`,
      `const c = defineScriptVarFamily({ prefix: "--slot-w-", reach: "subtree", why: "the cells" });`,
    ].join("\n");
    expect(
      varDeclarations(src).map((d) => (d.ok ? [d.name, d.reach] : d.problem)),
    ).toEqual([
      ["--sheet-offset", "self"],
      ["--h", "subtree"],
      ["--slot-w-*", "subtree"],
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

  test("refuses a self family: it has no names app.css can declare", () => {
    const src = `defineScriptVarFamily({ prefix: "--slot-w-", reach: "self" });`;
    expect(varDeclarations(src).map((d) => d.ok)).toEqual([false]);
  });
});

describe("scriptVarsCss", () => {
  test("one non-inherited @property per self name, sorted and deduplicated", () => {
    const css = scriptVarsCss(["--b", "--a", "--b"]);
    expect(css.split("\n").slice(1, -1)).toEqual([
      `@property --a { syntax: "*"; inherits: false; }`,
      `@property --b { syntax: "*"; inherits: false; }`,
    ]);
  });

  test("reads the block back out of a stylesheet, or null without one", () => {
    const block = scriptVarsCss(["--a"]);
    expect(scriptVarsBlockOf(`a {}\n${block}\nb {}`)).toBe(block);
    expect(scriptVarsBlockOf(`a {}\n${SCRIPT_VARS_BEGIN}\n`)).toBeNull();
  });
});

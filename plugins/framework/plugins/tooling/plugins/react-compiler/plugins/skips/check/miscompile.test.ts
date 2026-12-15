import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { transformSync } from "@babel/core";
import reactCompiler from "babel-plugin-react-compiler";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { miscompilesOf } from "./compiler-skips.scan";

// babel-plugin-react-compiler 1.0.0 lowers a destructuring ASSIGNMENT whose
// targets split across a memo scope (`a` stays inside, `b` is read after it)
// to `({ a, b: t2 } = f(x)); b = t2;` with no `let t2`: `t2` binds to the
// JSX temp `let t2` declared further down, and the render throws "Cannot
// access 't2' before initialization" (AskUserQuestionToolView,
// report-1797359748-d0ee9d). The fold reads every compiled module for it.

const SPLIT_DESTRUCTURE = `
declare function f(x: unknown): { a: number[]; b: string };
declare function h(a: unknown): number[];
export function C({ x, z }: { x: unknown; z: boolean }) {
  let b = "";
  let a = null;
  if (z) {
    ({ a, b } = f(x));
  }
  const s = h(a);
  return <div>{s}{b}</div>;
}
`;

// The rewrite the check's hint names: a fresh const, each variable assigned.
const FRESH_CONST = SPLIT_DESTRUCTURE.replace(
  "({ a, b } = f(x));",
  "const r = f(x);\n    a = r.a;\n    b = r.b;",
);

async function buildOptions(): Promise<Record<string, unknown>> {
  const mod = (await import(
    join(
      REPO_ROOT,
      "plugins/framework/plugins/tooling/plugins/react-compiler/vite/index.ts",
    )
  )) as {
    default: (o: { repoRoot: string }) => {
      plugin: readonly [string, Record<string, unknown>];
    };
  };
  return mod.default({ repoRoot: REPO_ROOT }).plugin[1];
}

async function compile(src: string): Promise<string> {
  const out = transformSync(src, {
    babelrc: false,
    configFile: false,
    filename: "x.tsx",
    parserOpts: { sourceType: "module", plugins: ["jsx", "typescript"] },
    plugins: [
      [reactCompiler, { ...(await buildOptions()), panicThreshold: "all" }],
    ],
  });
  return out!.code!;
}

describe("miscompilesOf", () => {
  test("names the destructuring temp the compiler leaves undeclared", async () => {
    const out = await compile(SPLIT_DESTRUCTURE);
    expect(miscompilesOf(SPLIT_DESTRUCTURE, out, "x.tsx", true)).toEqual([
      { path: "x.tsx", fn: "C", name: "t2", problem: "before-declaration" },
    ]);
  });

  test("the fresh-const rewrite compiles clean", async () => {
    const out = await compile(FRESH_CONST);
    expect(out).toContain("react/compiler-runtime");
    expect(miscompilesOf(FRESH_CONST, out, "x.tsx", true)).toEqual([]);
  });

  test("an undeclared name the output writes is unbound", () => {
    const src = "export function C() { return null; }";
    const out =
      'import { c as _c } from "react/compiler-runtime";\nexport function C() { t9 = 1; const t1 = () => t2; const t2 = 0; return Symbol.for("x"); }';
    expect(miscompilesOf(src, out, "x.tsx", true)).toEqual([
      { path: "x.tsx", fn: "C", name: "t9", problem: "unbound" },
    ]);
  });
});

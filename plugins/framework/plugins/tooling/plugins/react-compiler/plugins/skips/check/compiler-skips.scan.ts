import { transformSync, type NodePath, type PluginObj } from "@babel/core";
import reactCompiler from "babel-plugin-react-compiler";
import type {
  FileFold,
  FoldContext,
} from "@plugins/plugin-meta/plugins/plugin-records/core";

// The per-file half of `react-compiler:no-silent-skips`, as a fold kept along
// the directory tree: each module compiled on its own bytes with the build's
// own compiler options (the fold context), so a pass after an edit compiles
// only the edited files. Its records are keyed by this module's closure, the
// compiler package included, so a compiler upgrade re-folds every file.
//
// The same pass reads the compiled output for names the compiler bound out of
// place (`CompilerMiscompile`): babel-plugin-react-compiler 1.0.0 lowers
// `({ a, b } = f())`, where `a` stays inside a memo scope and `b` leaves it, to
// `({ a, b: t2 } = f()); b = t2;` with no `let t2` — so `t2` binds to a later
// `let t2` of the function and throws "Cannot access 't2' before
// initialization" (AskUserQuestionToolView, report-1797359748-d0ee9d). Fixed
// upstream in the 2026-05-07 experimental, not in a release yet.

/** The build's compiler options, read off react-compiler's `vite/index.ts`. */
// A type alias, not an interface: the fold context must be plain JSON data.
export type SkipsContext = {
  readonly options: { readonly [key: string]: FoldContext };
};

/** One component or hook the compiler leaves uncompiled. */
export interface CompilerSkip {
  /** Repo-relative path. */
  path: string;
  /** Line of the function the compiler skipped. */
  line: number;
  /** Its name, as the source spells it on that line (`?` when none). */
  fn: string;
  /** The compiler's category (`Todo`, `Hooks`, `Refs`, …). */
  category: string;
  /** The compiler's own reason, first line. */
  reason: string;
}

/**
 * A name the compiled output reads or writes out of place: unbound (an
 * implicit global) or before its `let` / `const` / `class` in the same
 * function (a temporal-dead-zone throw). The source had neither, so the
 * compiler made it.
 */
export interface CompilerMiscompile {
  /** Repo-relative path. */
  path: string;
  /** The compiled function it sits in (`?` at module level). */
  fn: string;
  /** The name, as the compiled output spells it (`t8`). */
  name: string;
  problem: "unbound" | "before-declaration";
}

export interface CompilerFindings {
  skips: CompilerSkip[];
  miscompiles: CompilerMiscompile[];
}

// The build's prefilter (react-compiler's `vite/index.ts`, `appliesTo`): a
// `.ts` module naming no hook and not opting in holds nothing `infer` compiles.
const HOOK_TOKEN_RE = /\buse[A-Z0-9]/;
const USE_MEMO_RE = /["']use memo["']/;

const NAME_RE =
  /(?:function\s*\*?\s*([A-Za-z_$][\w$]*))|(?:(?:const|let|var)\s+([A-Za-z_$][\w$]*))|(?:^\s*([A-Za-z_$][\w$]*)\s*[(:=])/;

function fnNameAt(lines: readonly string[], line: number): string {
  const m = NAME_RE.exec(lines[line - 1] ?? "");
  return m?.[1] ?? m?.[2] ?? m?.[3] ?? "?";
}

interface LoggedError {
  kind: string;
  fnLoc?: { start?: { line?: number } } | null;
  data?: string;
  detail?: {
    category?: string;
    reason?: string;
    options?: { category?: string; reason?: string };
  };
}

const BLOCK_SCOPED = new Set(["let", "const", "class"]);

function enclosingFnName(path: NodePath): string {
  // The innermost named function: a component nested in a plain function is
  // named by the component.
  for (
    let fn = path.getFunctionParent();
    fn;
    fn = fn.parentPath?.getFunctionParent() ?? null
  ) {
    const node = fn.node;
    if ("id" in node && node.id?.type === "Identifier") return node.id.name;
    if (fn.parentPath?.isVariableDeclarator()) {
      const id = fn.parentPath.node.id;
      if (id.type === "Identifier") return id.name;
    }
  }
  return "?";
}

/**
 * Names `code` binds out of place, keyed `name problem` → the function it sits
 * in: unbound names, and block-scoped bindings read or written before their
 * declaration in the same function (a nested function may run later, so it is
 * not counted).
 */
function outOfPlaceNames(
  code: string,
  rel: string,
  tsx: boolean,
): Map<string, CompilerMiscompile> {
  const found = new Map<string, CompilerMiscompile>();
  const add = (path: NodePath, m: Omit<CompilerMiscompile, "fn" | "path">) => {
    const key = `${m.name} ${m.problem}`;
    if (!found.has(key))
      found.set(key, { ...m, path: rel, fn: enclosingFnName(path) });
  };
  const collect = (): PluginObj => ({
    visitor: {
      Program(program) {
        program.scope.crawl();
        // Babel's own list of unbound names, each to the last node it saw.
        const globals = (
          program.scope as unknown as { globals: Record<string, unknown> }
        ).globals;
        const seen = new Set<unknown>();
        program.traverse({
          Identifier(id) {
            if (globals[id.node.name] === id.node)
              add(id, { name: id.node.name, problem: "unbound" });
          },
          Scopable(p) {
            if (seen.has(p.scope)) return;
            seen.add(p.scope);
            for (const [name, b] of Object.entries(p.scope.bindings)) {
              if (!BLOCK_SCOPED.has(b.kind)) continue;
              const declStart = b.identifier.start;
              if (declStart == null) continue;
              const declFn = b.path.getFunctionParent()?.node ?? null;
              for (const use of [
                ...b.referencePaths,
                ...b.constantViolations,
              ]) {
                if (use.node.start == null || use.node.start >= declStart)
                  continue;
                if ((use.getFunctionParent()?.node ?? null) !== declFn)
                  continue;
                add(use, { name, problem: "before-declaration" });
              }
            }
          },
        });
      },
    },
  });
  transformSync(code, {
    babelrc: false,
    configFile: false,
    filename: rel,
    code: false,
    parserOpts: {
      sourceType: "module",
      allowAwaitOutsideFunction: true,
      plugins: tsx ? ["jsx", "typescript"] : ["typescript"],
    },
    plugins: [collect],
  });
  return found;
}

export const compilerSkipsFold: FileFold<SkipsContext, CompilerFindings> = {
  url: import.meta.url,
  scan(src, rel, context) {
    const tsx = rel.endsWith(".tsx");
    if (!tsx && !HOOK_TOKEN_RE.test(src) && !USE_MEMO_RE.test(src))
      return { skips: [], miscompiles: [] };
    const errors: LoggedError[] = [];
    const out = transformSync(src, {
      babelrc: false,
      configFile: false,
      filename: rel,
      ast: false,
      parserOpts: {
        sourceType: "module",
        allowAwaitOutsideFunction: true,
        plugins: tsx ? ["jsx", "typescript"] : ["typescript"],
      },
      plugins: [
        [
          reactCompiler,
          {
            ...context.options,
            // Never throw: the build's own threshold leaves a failing function
            // uncompiled; here every one is logged instead, the whole file kept.
            panicThreshold: "none",
            logger: {
              logEvent: (_file: string | null, e: LoggedError) => {
                if (e.kind === "CompileError" || e.kind === "PipelineError")
                  errors.push(e);
              },
            },
          },
        ],
      ],
    });
    const lines = src.split("\n");
    const byFn = new Map<number, CompilerSkip>();
    for (const e of errors) {
      const line = e.fnLoc?.start?.line ?? 0;
      if (byFn.has(line)) continue;
      const d = e.detail?.options ?? e.detail;
      byFn.set(line, {
        path: rel,
        line,
        fn: fnNameAt(lines, line),
        category: d?.category ?? e.kind,
        reason: (d?.reason ?? e.data ?? "").split("\n")[0]!.slice(0, 200),
      });
    }
    const skips = [...byFn.values()].sort((a, b) => a.line - b.line);
    return { skips, miscompiles: miscompilesOf(src, out?.code, rel, tsx) };
  },
  combine: (parts) => ({
    skips: parts.flatMap((p) => p.skips),
    miscompiles: parts.flatMap((p) => p.miscompiles),
  }),
};

/**
 * What the compiled output binds out of place that the source did not: only
 * a compiled module is read (the compiler hands back the rest unchanged).
 */
export function miscompilesOf(
  src: string,
  compiled: string | null | undefined,
  rel: string,
  tsx: boolean,
): CompilerMiscompile[] {
  if (compiled == null || !compiled.includes("react/compiler-runtime"))
    return [];
  const before = outOfPlaceNames(src, rel, tsx);
  return [...outOfPlaceNames(compiled, rel, tsx)]
    .filter(([key]) => !before.has(key))
    .map(([, m]) => m)
    .filter((m) => m.problem !== "unbound" || !COMPILER_GLOBALS.has(m.name));
}

/** Names the compiler's own output reads from the global scope. */
const COMPILER_GLOBALS = new Set(["Symbol", "undefined"]);

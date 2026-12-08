import type { FileFold } from "@plugins/plugin-meta/plugins/plugin-records/core";
import ts from "typescript";
import { DECLARE, DECLARE_FAMILY } from "./scan";
import {
  compoundTokens,
  elsewhereVariant,
  subjectOf,
  tokenAround,
} from "./selectors";
import {
  combineParts,
  emptyPart,
  lineOf,
  onCommentLine,
  readsIn,
  scanStylesheet,
  type SelfReadsPart,
  type SelfVars,
} from "./self-reads";

// `script-var:self-reads`' per-file work as a fold kept along the directory
// tree: a pass after an edit re-reads only the edited files. The declared
// self vars are the fold's context (the declarations fold's answer), so
// declaring one re-folds every file — the only edit that can change another
// file's part.

/** A script's class tokens: a self var read under a variant that styles another element. */
function scanClassTokens(
  src: string,
  rel: string,
  vars: SelfVars,
  part: SelfReadsPart,
): void {
  for (const read of readsIn(src, vars)) {
    if (onCommentLine(src, read.index)) continue;
    const token = tokenAround(src, read.index);
    const variant = elsewhereVariant(token);
    if (variant !== null)
      part.problems.push(
        `  ${rel}:${lineOf(src, read.index)} — \`${token}\` reads ${read.name} under \`${variant}\`, on another element than the one carrying the class`,
      );
  }
}

type JsxTag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function attributeOf(el: JsxTag, name: string): ts.JsxAttribute | undefined {
  return el.attributes.properties.find(
    (p): p is ts.JsxAttribute =>
      ts.isJsxAttribute(p) && p.name.getText() === name,
  );
}

/** What a selector could name `el` by, from its literal attributes. */
function elementTokens(el: JsxTag): string[] {
  const out = new Set<string>();
  const tag = el.tagName.getText();
  if (/^[a-z]/.test(tag)) out.add(tag);
  for (const p of el.attributes.properties) {
    if (!ts.isJsxAttribute(p)) continue;
    const name = p.name.getText();
    if (name === "className" || name === "class") {
      const visit = (n: ts.Node): void => {
        if (
          ts.isStringLiteral(n) ||
          ts.isNoSubstitutionTemplateLiteral(n) ||
          ts.isTemplateHead(n) ||
          ts.isTemplateMiddle(n) ||
          ts.isTemplateTail(n)
        )
          for (const word of n.text.split(/\s+/))
            if (word !== "") out.add(`.${word}`);
        ts.forEachChild(n, visit);
      };
      if (p.initializer) visit(p.initializer);
    } else if (/^(data-|aria-)|^role$/.test(name)) out.add(`[${name}`);
    else if (
      name === "id" &&
      p.initializer !== undefined &&
      ts.isStringLiteral(p.initializer)
    )
      out.add(`#${p.initializer.text}`);
  }
  return [...out];
}

function stripExpr(e: ts.Expression): ts.Expression {
  let x = e;
  while (
    ts.isParenthesizedExpression(x) ||
    ts.isNonNullExpression(x) ||
    ts.isAsExpression(x) ||
    ts.isSatisfiesExpression(x)
  )
    x = x.expression;
  return x;
}

/** The JSX element whose attribute `n` sits in, with that attribute's name. */
function enclosingAttribute(n: ts.Node): { attr: string; el: JsxTag } | null {
  for (let p: ts.Node = n.parent; !ts.isSourceFile(p); p = p.parent) {
    if (ts.isJsxAttribute(p))
      return { attr: p.name.getText(), el: p.parent.parent };
    if (ts.isJsxElement(p) || ts.isJsxSelfClosingElement(p)) return null;
  }
  return null;
}

/** The name of the const / function `n` is defined in, or null. */
function enclosingBindingName(n: ts.Node): string | null {
  for (let p: ts.Node = n.parent; !ts.isSourceFile(p); p = p.parent) {
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name))
      return p.name.text;
    if (ts.isFunctionDeclaration(p) && p.name) return p.name.text;
    if (ts.isSourceFile(p)) return null;
  }
  return null;
}

function mentions(node: ts.Node | undefined, id: string): boolean {
  return node !== undefined && new RegExp(`\\b${id}\\b`).test(node.getText());
}

/**
 * A declaring module's part: its self handles must stay private (every write
 * is then in this file), each write is tied to the JSX element it lands on,
 * and an element of this file that reads the var without writing it is
 * refused.
 */
function scanDeclaringModule(
  src: string,
  rel: string,
  vars: SelfVars,
  part: SelfReadsPart,
): void {
  const sf = ts.createSourceFile(
    rel,
    src,
    ts.ScriptTarget.Latest,
    true,
    rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const at = (n: ts.Node) =>
    `${rel}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;

  // The self handles: const → its key; families' too.
  const handles = new Map<string, string>();
  const families = new Map<string, string>();
  const elements: JsxTag[] = [];
  const calls: ts.CallExpression[] = [];
  const assignments: ts.BinaryExpression[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n))
      elements.push(n);
    if (ts.isCallExpression(n)) calls.push(n);
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.EqualsToken
    )
      assignments.push(n);
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.initializer !== undefined
    ) {
      const init = stripExpr(n.initializer);
      if (
        ts.isCallExpression(init) &&
        ts.isIdentifier(init.expression) &&
        (init.expression.text === DECLARE ||
          init.expression.text === DECLARE_FAMILY)
      ) {
        const text = init.arguments[0]?.getText() ?? "";
        const name = /\b(?:name|prefix):\s*["'`](--[\w-]+)["'`]/.exec(text);
        if (name !== null && /\breach:\s*["'`]self["'`]/.test(text)) {
          if (init.expression.text === DECLARE)
            handles.set(n.name.text, name[1]!);
          else families.set(n.name.text, `${name[1]!}*`);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (handles.size === 0 && families.size === 0) return;

  // Private: exported, a handle could be written on an element of another
  // module, where no read of this one can be tied to it.
  for (const stmt of sf.statements) {
    const names: string[] = [];
    if (
      ts.isVariableStatement(stmt) &&
      stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    )
      for (const d of stmt.declarationList.declarations)
        if (ts.isIdentifier(d.name)) names.push(d.name.text);
    if (
      ts.isExportDeclaration(stmt) &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause)
    )
      for (const e of stmt.exportClause.elements)
        names.push((e.propertyName ?? e.name).text);
    if (ts.isExportAssignment(stmt) && ts.isIdentifier(stmt.expression))
      names.push(stmt.expression.text);
    for (const id of names) {
      const key = handles.get(id) ?? families.get(id);
      if (key !== undefined)
        part.problems.push(
          `  ${at(stmt)} — ${key} is \`reach: "self"\` and exported: write it only in the module that declares it, so its writes and reads can be tied to one element`,
        );
    }
  }

  /** The handle key a `.style` / `.set` callee's object is, or null. */
  const keyOfHandle = (obj: ts.Expression): string | null => {
    const o = stripExpr(obj);
    if (ts.isIdentifier(o)) return handles.get(o.text) ?? null;
    if (
      ts.isCallExpression(o) &&
      ts.isPropertyAccessExpression(o.expression) &&
      o.expression.name.text === "of" &&
      ts.isIdentifier(o.expression.expression)
    )
      return families.get(o.expression.expression.text) ?? null;
    return null;
  };

  /** The ref a `.set(target)` target reads (`ref.current`, a const holding it), or null. */
  const refOf = (e: ts.Expression, depth = 0): string | null => {
    const x = stripExpr(e);
    if (
      ts.isPropertyAccessExpression(x) &&
      x.name.text === "current" &&
      ts.isIdentifier(x.expression)
    )
      return x.expression.text;
    if (ts.isIdentifier(x) && depth < 3) {
      let found: string | null = null;
      const look = (n: ts.Node): void => {
        if (found !== null) return;
        if (
          ts.isVariableDeclaration(n) &&
          ts.isIdentifier(n.name) &&
          n.name.text === x.text &&
          n.initializer
        )
          found = refOf(n.initializer, depth + 1);
        ts.forEachChild(n, look);
      };
      look(sf);
      return found;
    }
    return null;
  };

  /** A callback ref's parameter: `ref={(el) => v.set(el, …)}`. */
  const callbackRefElement = (e: ts.Expression): JsxTag | null => {
    const x = stripExpr(e);
    if (!ts.isIdentifier(x)) return null;
    for (let p: ts.Node = x.parent; !ts.isSourceFile(p); p = p.parent) {
      if (
        (ts.isArrowFunction(p) || ts.isFunctionExpression(p)) &&
        p.parameters.some((q) => q.name.getText() === x.text)
      ) {
        const owner = enclosingAttribute(p);
        return owner?.attr === "ref" ? owner.el : null;
      }
    }
    return null;
  };

  /**
   * The elements a ref lands on: `ref={r}`, or a callback ref that assigns
   * it (`const setRefs = (node) => { r.current = node; }`, `ref={setRefs}`).
   */
  const elementsTaking = (ref: string): JsxTag[] => {
    const via = new Set([ref]);
    for (const n of assignments)
      if (
        ts.isPropertyAccessExpression(n.left) &&
        n.left.name.text === "current" &&
        n.left.expression.getText() === ref
      ) {
        const binding = enclosingBindingName(n);
        if (binding !== null) via.add(binding);
      }
    return elements.filter((el) =>
      [...via].some((id) => mentions(attributeOf(el, "ref")?.initializer, id)),
    );
  };

  /**
   * The selector a `.set(target)` target was found by, when it is a const
   * initialized by a lookup with a literal selector
   * (`root.closest(".page")`, `q(sec, ".row")`), or null.
   */
  const selectorOf = (e: ts.Expression): string | null => {
    const x = stripExpr(e);
    if (!ts.isIdentifier(x)) return null;
    let found: string | null = null;
    const look = (n: ts.Node): void => {
      if (found !== null) return;
      if (
        ts.isVariableDeclaration(n) &&
        ts.isIdentifier(n.name) &&
        n.name.text === x.text &&
        n.initializer
      ) {
        const init = stripExpr(n.initializer);
        const lit = ts.isCallExpression(init)
          ? init.arguments.at(-1)
          : undefined;
        if (
          lit !== undefined &&
          (ts.isStringLiteral(lit) ||
            ts.isNoSubstitutionTemplateLiteral(lit)) &&
          /^[.#[a-z]/.test(lit.text)
        )
          found = lit.text;
      }
      ts.forEachChild(n, look);
    };
    look(sf);
    return found;
  };

  const writtenOn = new Map<string, Set<JsxTag>>();
  const write = (key: string, el: JsxTag) => {
    let set = writtenOn.get(key);
    if (!set) writtenOn.set(key, (set = new Set()));
    set.add(el);
  };
  const unresolved = (key: string, n: ts.Node) =>
    (part.unresolved[key] ??= []).push(at(n));

  for (const call of calls) {
    if (!ts.isPropertyAccessExpression(call.expression)) continue;
    const method = call.expression.name.text;
    if (method !== "style" && method !== "set") continue;
    const key = keyOfHandle(call.expression.expression);
    if (key === null) continue;
    if (method === "style") {
      const owner = enclosingAttribute(call);
      if (owner?.attr === "style") {
        write(key, owner.el);
        continue;
      }
      // A style object built apart (`const style = { ...v.style(x) }`,
      // a function returning one): the elements whose `style` names it.
      const binding = enclosingBindingName(call);
      const els =
        binding === null
          ? []
          : elements.filter((el) =>
              mentions(attributeOf(el, "style")?.initializer, binding),
            );
      if (els.length === 0) unresolved(key, call);
      for (const el of els) write(key, el);
      continue;
    }
    const target = call.arguments[0];
    if (target === undefined) continue;
    const cb = callbackRefElement(target);
    if (cb !== null) {
      write(key, cb);
      continue;
    }
    const ref = refOf(target);
    const els = ref === null ? [] : elementsTaking(ref);
    for (const el of els) write(key, el);
    if (els.length > 0) continue;
    const found = selectorOf(target);
    if (found === null) unresolved(key, call);
    else
      (part.writers[key] ??= []).push({
        at: at(call),
        tokens: compoundTokens(subjectOf(found)),
      });
  }

  for (const [key, els] of writtenOn)
    for (const el of els)
      (part.writers[key] ??= []).push({
        at: at(el),
        tokens: elementTokens(el),
      });

  // An element of this module reading a self var it does not write.
  const own = new Set([...handles.values(), ...families.values()]);
  for (const el of elements) {
    for (const attr of ["className", "style"]) {
      const init = attributeOf(el, attr)?.initializer;
      if (init === undefined) continue;
      for (const read of readsIn(init.getText(), vars)) {
        if (!own.has(read.key)) continue;
        const writers = writtenOn.get(read.key);
        if (writers?.has(el)) continue;
        let below = false;
        for (let p: ts.Node = el.parent; !ts.isSourceFile(p); p = p.parent) {
          const tag = ts.isJsxElement(p) ? p.openingElement : null;
          if (tag !== null && writers?.has(tag)) below = true;
        }
        if (below)
          part.problems.push(
            `  ${at(el)} — <${el.tagName.getText()}> reads ${read.name} below the element it is written on`,
          );
        else if (part.unresolved[read.key] === undefined)
          part.problems.push(
            `  ${at(el)} — <${el.tagName.getText()}> reads ${read.name} on an element it is not written on`,
          );
      }
    }
  }
}

/** One script's part. */
export function scanScript(
  src: string,
  rel: string,
  vars: SelfVars,
): SelfReadsPart {
  const part = emptyPart();
  scanClassTokens(src, rel, vars, part);
  if (src.includes(DECLARE) && /\breach:\s*["'`]self/.test(src))
    scanDeclaringModule(src, rel, vars, part);
  return part;
}

export interface SelfReadsContext {
  [key: string]: readonly string[];
  names: readonly string[];
  prefixes: readonly string[];
}

export const selfReadsFold: FileFold<SelfReadsContext, SelfReadsPart> = {
  url: import.meta.url,
  scan(src, rel, context) {
    const vars: SelfVars = context;
    return rel.endsWith(".css")
      ? scanStylesheet(src, rel, vars)
      : scanScript(src, rel, vars);
  },
  combine: combineParts,
};

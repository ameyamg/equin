import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESTree } from "@typescript-eslint/utils";
import type { LintToolkit } from "@plugins/framework/plugins/tooling/plugins/lint/core";

const createRule = lintRuleCreator(import.meta.url);

/**
 * no-hover-only-reveal
 *
 * A class set that hides an element at rest (`opacity-0`, `invisible`,
 * `hidden`) and brings it back only on hover (`hover:`, `group-hover:`,
 * `peer-hover:`, an arbitrary variant naming `:hover`) draws a control a
 * finger can never reach: Tailwind wraps every hover variant in
 * a hover-capable media query, so on a phone no such rule ever applies.
 *
 * The class set passes once it also says what touch shows: a `touch:` class
 * that undoes the hiding (`touch:opacity-100`, `touch:visible`, `touch:flex`).
 * The usual way to get one is not to write it: `hoverRevealTarget` /
 * `hoverRevealClass` (`primitives/hover-reveal`) and `RowActions`
 * (`primitives/row-actions`) carry the touch path already.
 *
 * Hover used for style (a background, a colour) is not a reveal and is never
 * flagged; neither is a reveal on focus or on a data state, nor decoration
 * that stays `pointer-events-none` when shown (a grip line, a faint hint).
 *
 * No flaw: Tailwind classes are strings, so no API can stop a hover variant
 * from being written; the primitives are the path that cannot get it wrong.
 */

/** What a hiding utility hides, by the property that hides it. */
export type HideKind = "opacity" | "visibility" | "display";

/** A hiding utility, written without a variant: the element's rest state. */
export const HIDE: Record<string, HideKind> = {
  "opacity-0": "opacity",
  invisible: "visibility",
  hidden: "display",
};

/** Which hide a utility undoes, if any. */
export function undoes(base: string): HideKind | undefined {
  if (/^opacity-(?!0$)[\w./[\]%-]+$/.test(base)) return "opacity";
  if (base === "visible") return "visibility";
  if (
    /^(block|inline|inline-block|inline-flex|flex|grid|inline-grid|contents|table)$/.test(
      base,
    )
  )
    return "display";
  return undefined;
}

/** Split a token into its variants and its utility, brackets respected. */
export function splitToken(token: string): {
  variants: string[];
  base: string;
} {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth--;
    else if (ch === ":" && depth === 0) {
      parts.push(token.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(token.slice(start));
  const base = (parts.pop() ?? "").replace(/^!+/, "").replace(/!+$/, "");
  return { variants: parts, base };
}

/** `hover`, `group-hover`, `group-hover/name`, `peer-hover/name`, or an
 *  arbitrary variant whose selector holds `:hover` (but not `:not(:hover)`). */
export function isHoverVariant(variant: string): boolean {
  if (/^(group-|peer-)?hover(\/[\w-]+)?$/.test(variant)) return true;
  return (
    variant.includes("[") &&
    variant.includes(":hover") &&
    !variant.includes(":not(:hover)")
  );
}

export interface HoverOnlyVerdict {
  hides: boolean;
  /** `pointer-events-none` at rest and never turned back on: decoration (a
   *  grip line, a faint hint), not a control a finger needs to reach. */
  inert: boolean;
  revealsOnHover: boolean;
  /** Touch undoes every hide the rest state has — and, when hover turns
   *  pointer events back on, touch does too (shown but unpressable is no
   *  touch path). */
  revealsOnTouch: boolean;
}

/** What a class set does about hover, read token by token. Pure, for tests. */
export function judgeHoverReveal(tokens: Iterable<string>): HoverOnlyVerdict {
  const hidden = new Set<HideKind>();
  const touchUndoes = new Set<HideKind>();
  let revealsOnHover = false;
  let restsInert = false;
  let hoverPointerOn = false;
  let touchPointerOn = false;
  let anyPointerOn = false;
  for (const token of tokens) {
    const { variants, base } = splitToken(token);
    if (variants.length === 0) {
      const kind = HIDE[base];
      if (kind) hidden.add(kind);
      if (base === "pointer-events-none") restsInert = true;
      continue;
    }
    const hover = variants.some(isHoverVariant);
    const touch = variants.includes("touch");
    if (base === "pointer-events-auto") {
      anyPointerOn = true;
      if (hover) hoverPointerOn = true;
      if (touch) touchPointerOn = true;
      continue;
    }
    const kind = undoes(base);
    if (!kind) continue;
    if (hover) revealsOnHover = true;
    if (touch) touchUndoes.add(kind);
  }
  const hides = hidden.size > 0;
  return {
    hides,
    inert: restsInert && !anyPointerOn,
    revealsOnHover,
    revealsOnTouch:
      hides &&
      [...hidden].every((k) => touchUndoes.has(k)) &&
      (!hoverPointerOn || touchPointerOn),
  };
}

export default function buildRule({
  collectTokens,
  CLASS_ATTRS,
  CLASS_BUILDERS,
}: LintToolkit) {
  /** A class-builder call written inside another class context is checked
   *  as part of that context, not again on its own. */
  function insideClassContext(node: TSESTree.Node): boolean {
    for (let cur = node.parent; cur; cur = cur.parent) {
      if (
        cur.type === "JSXAttribute" &&
        cur.name.type === "JSXIdentifier" &&
        CLASS_ATTRS.test(cur.name.name)
      )
        return true;
      if (
        cur.type === "CallExpression" &&
        cur.callee.type === "Identifier" &&
        CLASS_BUILDERS.has(cur.callee.name)
      )
        return true;
    }
    return false;
  }

  return createRule({
    name: "no-hover-only-reveal",
    meta: {
      type: "problem",
      docs: {
        description:
          "Disallow a class set that hides an element at rest and reveals it only on hover — a phone never hovers, so the control is unreachable by touch. Use hoverRevealTarget / hoverRevealClass (primitives/hover-reveal) or RowActions (primitives/row-actions), which carry the touch path, or add a touch: class that shows it.",
      },
      schema: [],
      messages: {
        hoverOnly:
          "This class set hides the element at rest and shows it only on hover. A phone never hovers (Tailwind applies hover variants only on a device that can hover), so a finger can never reach it. " +
          "Use hoverRevealTarget + hoverRevealGroup / hoverRevealClass from @plugins/primitives/plugins/hover-reveal/web, or RowActions for a row's action cluster — both are shown at rest on touch. " +
          "If it is information rather than a control and must stay a hand-written reveal, say what touch shows with a touch: class (touch:opacity-100, touch:visible, touch:flex).",
      },
    },
    defaultOptions: [],
    create(context) {
      const sourceCode = context.sourceCode;
      function check(node: TSESTree.Node, value: TSESTree.Node | null) {
        const tokens = new Set<string>();
        collectTokens(sourceCode, value, tokens);
        const v = judgeHoverReveal(tokens);
        if (v.hides && v.revealsOnHover && !v.revealsOnTouch && !v.inert)
          context.report({ node, messageId: "hoverOnly" });
      }
      return {
        JSXAttribute(node: TSESTree.JSXAttribute) {
          if (node.name.type !== "JSXIdentifier") return;
          if (!CLASS_ATTRS.test(node.name.name)) return;
          check(node, node.value);
        },
        CallExpression(node: TSESTree.CallExpression) {
          if (node.callee.type !== "Identifier") return;
          if (!CLASS_BUILDERS.has(node.callee.name)) return;
          if (insideClassContext(node)) return;
          check(node, node);
        },
      };
    },
  });
}

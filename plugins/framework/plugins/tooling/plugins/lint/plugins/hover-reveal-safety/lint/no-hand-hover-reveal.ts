import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESTree } from "@typescript-eslint/utils";
import type { LintToolkit } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import {
  HIDE,
  isHoverVariant,
  splitToken,
  undoes,
  type HideKind,
} from "./no-hover-only-reveal";

const createRule = lintRuleCreator(import.meta.url);

/**
 * no-hand-hover-reveal
 *
 * A class set that hides an element at rest (`opacity-0`, `invisible`,
 * `hidden`) and shows it under a hovered or focus-within box (`hover:`,
 * `group-hover/x:`, `peer-hover:`, `group-focus-within:`, an arbitrary
 * variant naming `:hover` / `:focus-within`) hand-builds the hover reveal
 * `primitives/hover-reveal` draws: `hoverRevealTarget` /
 * `hoverRevealTargetWithGroupFocus` under `hoverRevealGroup`, or
 * `useHoverReveal()`. The primitive couples pointer events, carries the touch
 * path and scopes nested reveals; a hand copy re-decides each, and the copies
 * drift (a reveal with no pointer coupling, one with no touch path).
 *
 * Its stylesheet half is the check `css:no-hand-built-shape:hover-reveal`
 * (`primitives/css`), which reads the same shape from feature CSS.
 *
 * Seen through the shared class-token walk, so a hoisted `const` is read like
 * an inline literal; an imported class string (the primitive's own targets)
 * is not, which is the point: using the primitive is never a hand reveal.
 *
 * No flaw: Tailwind classes are strings, so no API can stop a hover variant
 * from being written; the primitive is the path that cannot get it wrong.
 */

/** A variant that applies under a hovered box (no-hover-only-reveal's own
 *  reading) or a focus-within one. */
function isRevealVariant(variant: string): boolean {
  if (isHoverVariant(variant)) return true;
  if (/^(group-|peer-)?focus-within(\/[\w-]+)?$/.test(variant)) return true;
  return (
    variant.includes("[") &&
    variant.includes(":focus-within") &&
    !variant.includes(":not(:focus-within)")
  );
}

/**
 * Whether a class set hides at rest and shows on hover / focus-within — and
 * is a control: a set that stays `pointer-events-none` (never turned back
 * on) is decoration (a grip line, a scrub ghost), as no-hover-only-reveal
 * reads it. Pure.
 */
export function isHandHoverReveal(tokens: Iterable<string>): boolean {
  const hidden = new Set<HideKind>();
  const shown = new Set<HideKind>();
  let restsInert = false;
  let pointerOn = false;
  for (const token of tokens) {
    const { variants, base } = splitToken(token);
    if (variants.length === 0) {
      const kind = HIDE[base];
      if (kind) hidden.add(kind);
      if (base === "pointer-events-none") restsInert = true;
      continue;
    }
    if (base === "pointer-events-auto") pointerOn = true;
    if (!variants.some(isRevealVariant)) continue;
    const kind = undoes(base);
    if (kind) shown.add(kind);
  }
  if (restsInert && !pointerOn) return false;
  return [...hidden].some((k) => shown.has(k));
}

export default function buildRule({
  collectTokens,
  CLASS_ATTRS,
  CLASS_BUILDERS,
}: LintToolkit) {
  /** A class-builder call inside another class context is checked as part of it. */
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
    name: "no-hand-hover-reveal",
    meta: {
      type: "problem",
      docs: {
        description:
          "Disallow a class set that hides an element at rest and shows it on hover or focus-within by hand — the hover reveal primitives/hover-reveal draws (hoverRevealTarget under hoverRevealGroup, useHoverReveal).",
      },
      schema: [],
      messages: {
        handReveal:
          "This class set hand-builds a hover reveal: hidden at rest, shown under a hovered or focus-within box. Draw it with @plugins/primitives/plugins/hover-reveal/web — hoverRevealTarget (or hoverRevealTargetWithGroupFocus / hoverRevealTargetInAnchor) on the target under hoverRevealGroup, or useHoverReveal() where reveals nest — which couples pointer events and shows the target at rest on touch. A row's trailing actions are RowActions (primitives/row-actions). " +
          'A shape neither draws is a local part: declare the file in its plugin\'s exempt/index.ts (`kind: "local-part"`, `tried: [{ part: "primitives/hover-reveal", lacks: "…" }]`).',
      },
    },
    defaultOptions: [],
    create(context) {
      const sourceCode = context.sourceCode;
      function check(node: TSESTree.Node, value: TSESTree.Node | null) {
        const tokens = new Set<string>();
        collectTokens(sourceCode, value, tokens);
        if (isHandHoverReveal(tokens))
          context.report({ node, messageId: "handReveal" });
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

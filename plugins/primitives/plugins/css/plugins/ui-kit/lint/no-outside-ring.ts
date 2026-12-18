import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESTree } from "@typescript-eslint/utils";
import type { LintToolkit } from "@plugins/framework/plugins/tooling/plugins/lint/core";
// Relative, same-plugin: a lint rule file cannot import a runtime value through
// an `@plugins/*` specifier (jiti, which loads eslint.config.ts, does not
// resolve the alias).
import {
  outsideRingClass,
  judgeCssRings,
  outsideRingInBlock,
  variantPrefixes,
  type RingDeclaration,
} from "../core/outside-ring";

const createRule = lintRuleCreator(import.meta.url);

/**
 * A ring drawn OUTSIDE the element's box, in any spelling script can write:
 *
 *   - Tailwind classes — `ring-*` / `ring-offset-*` / `outline-*` widths and an
 *     arbitrary ring shadow (`shadow-[0_0_0_2px_…]`) — on an element, in `cn()`,
 *     AND in any other string of the file (a class constant exported to another
 *     file, an object property, a hook's return value: the class walk only
 *     starts from a class context, so those used to pass);
 *   - an inline style object (`{ boxShadow: "0 0 0 3px …" }`, `{ outline:
 *     "2px solid", outlineOffset: 2 }`);
 *   - CSS held in a string (`"box-shadow: 0 0 0 2px red"`).
 *
 * Plugin stylesheets are the `ui-kit:no-outside-ring-css` check's; both read
 * the one classifier in `core/outside-ring.ts`.
 *
 * A ring shadow and an outline at offset ≥ 0 paint past the border, so any
 * clipping ancestor (a scroller, a sheet, a `region-line` bar) or an opaque
 * sibling cuts them. It only shows once the element lands flush against a
 * clipping edge — the Wish field's focus ring in the phone sheet's scroller, a
 * recording's failed-step ring in its filmstrip, the Prototypes gallery's hover
 * ring.
 *
 * The app's rings are drawn INSIDE the box, so nothing can clip them:
 *
 *   - focus (any `focus*` variant): nothing on a control (app.css's base
 *     ring covers every focused element), `focus-ring` only on one that draws
 *     its own outline (a state ring), `focus-ring-within` / `focus-ring-from`
 *     (a wrapper), `focus-border` / `focus-border-within` (a text field — no
 *     ring at all);
 *   - a state (selected, current, failed, active): `state-ring` /
 *     `state-ring-thin` with an `outline-<colour>`, plus `state-ring-gap` for a
 *     gap between the ring and the fill (app.css); in a style or a stylesheet,
 *     an `inset` shadow or an outline with a negative offset.
 *
 * No flaw: CSS has outside rings and Tailwind's ring / outline / shadow
 * utilities cannot be taken out of the class language, so the API (the
 * focus-* / state-ring utilities) stays beside them and this guard keeps the
 * raw spellings out. A cut-out (a badge separated from what it overhangs in
 * the ground's colour) is the `cutout-*` utility and a scrim around a box is
 * `spotlight`, both named roles in app.css. A syntax read cannot tell a cut
 * ring from one nothing clips (a floating panel, a glow): those are exempted
 * per site with the reason.
 *
 * Passes: zero widths, colour-only tokens, `outline-none` / `outline-hidden`,
 * an outline width with a negative `-outline-offset-*` beside it, a ring with
 * `ring-inset` beside it (classes of one element, or of one string outside a
 * class context, are judged together), and any length written through
 * `var()` / `calc()` (not resolved).
 */

type Context = Parameters<ReturnType<typeof createRule>["create"]>[0];

/** A class-name attribute or class-builder call: where the shared walk starts. */
function isClassContext(
  node: TSESTree.Node,
  CLASS_ATTRS: RegExp,
  CLASS_BUILDERS: ReadonlySet<string>,
): boolean {
  return (
    (node.type === "JSXAttribute" &&
      node.name.type === "JSXIdentifier" &&
      CLASS_ATTRS.test(node.name.name)) ||
    (node.type === "CallExpression" &&
      node.callee.type === "Identifier" &&
      CLASS_BUILDERS.has(node.callee.name))
  );
}

/** A CSS property name as a style object key spells it: `boxShadow` → `box-shadow`. */
function cssProp(key: TSESTree.Node): string | undefined {
  const name =
    key.type === "Identifier"
      ? key.name
      : key.type === "Literal" && typeof key.value === "string"
        ? key.value
        : undefined;
  return name?.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/**
 * A style value's possible static texts: a string, a number (React's px), a
 * template with its holes as `var()`, both arms of a ternary or `&&` / `||`,
 * and a same-file `const` it names (`boxShadow: PLAYING_GLOW`) — the value
 * read where it is written, as the class walk follows a hoisted class string.
 * A parameter, an import or a call stands for nothing.
 */
function styleTexts(
  sourceCode: Context["sourceCode"],
  value: TSESTree.Node,
  seen: Set<unknown> = new Set(),
): string[] {
  if (value.type === "Literal") {
    if (typeof value.value === "string") return [value.value];
    if (typeof value.value === "number") return [`${value.value}px`];
    return [];
  }
  if (value.type === "UnaryExpression")
    return value.operator === "-"
      ? styleTexts(sourceCode, value.argument, seen).map((t) => `-${t}`)
      : [];
  if (value.type === "TemplateLiteral")
    return [value.quasis.map((q) => q.value.cooked ?? "").join("var(--hole)")];
  if (value.type === "ConditionalExpression")
    return [
      ...styleTexts(sourceCode, value.consequent, seen),
      ...styleTexts(sourceCode, value.alternate, seen),
    ];
  if (value.type === "LogicalExpression")
    return [
      ...styleTexts(sourceCode, value.left, seen),
      ...styleTexts(sourceCode, value.right, seen),
    ];
  if (value.type === "TSAsExpression" || value.type === "TSSatisfiesExpression")
    return styleTexts(sourceCode, value.expression, seen);
  if (value.type !== "Identifier") return [];
  let scope: ReturnType<typeof sourceCode.getScope> | null =
    sourceCode.getScope(value);
  let variable;
  while (scope && !variable) {
    variable = scope.variables.find((v) => v.name === value.name);
    scope = scope.upper;
  }
  if (!variable || seen.has(variable)) return [];
  seen.add(variable);
  return variable.defs.flatMap((d) =>
    d.type === "Variable" && d.node.init
      ? styleTexts(sourceCode, d.node.init, seen)
      : [],
  );
}

/** Every way to pick one value per declaration (each list non-empty), capped. */
function combinations(
  options: { prop: string; values: string[] }[],
): RingDeclaration[][] {
  let out: RingDeclaration[][] = [[]];
  for (const [index, o] of options.entries()) {
    out = out.flatMap((pick) =>
      o.values.map((value) => [...pick, { prop: o.prop, value, index }]),
    );
    if (out.length > 64) out = out.slice(0, 64);
  }
  return out;
}

const STYLE_PROPS = new Set([
  "box-shadow",
  "outline",
  "outline-width",
  "outline-style",
  "outline-offset",
]);

export default function buildRule({
  collectTokenNodes,
  CLASS_ATTRS,
  CLASS_BUILDERS,
}: LintToolkit) {
  function reportClass(context: Context, node: TSESTree.Node, token: string) {
    const focus = variantPrefixes(token).some((v) => v.includes("focus"));
    context.report({
      node,
      messageId: focus ? "focusHalo" : "stateHalo",
      data: { token },
    });
  }

  return createRule({
    name: "no-outside-ring",
    meta: {
      type: "problem",
      docs: {
        description:
          "Disallow rings drawn outside the box — ring-*/ring-offset-*/outline-* widths and arbitrary ring shadows in any string, ring box-shadows and outward outlines in inline styles and CSS strings: a scroller or any clipping ancestor cuts them. For focus, a control needs nothing (the base ring); focus-ring-within/-from for a wrapper, focus-border(-within) for a field; state-ring(-thin) + outline-<colour> for a state.",
      },
      schema: [],
      messages: {
        focusHalo:
          "`{{token}}` hand-writes a focus indicator outside the box. A ring is a box-shadow and an " +
          "outline is drawn past the border, so a scroller or any clipping ancestor cuts it. Use the " +
          "app's treatment, drawn inside the box: on a control, nothing — every focused element already " +
          "gets the base ring (app.css; `focus-ring` only on a control that draws its own outline, e.g. a " +
          "state ring); `focus-ring-within` / `focus-ring-from` (a wrapper); or `focus-border` / " +
          "`focus-border-within` (a text field — no ring). " +
          "Last resort, for a ring nothing can clip: // eslint-disable-next-line ui-kit/no-outside-ring -- <why nothing clips it>.",
        stateHalo:
          "`{{token}}` draws a ring outside the box. A ring is a box-shadow and an outline is drawn " +
          "past the border, so a scroller or any clipping ancestor cuts it. Mark a state (selected, " +
          "current, failed) with `state-ring` (2px) or `state-ring-thin` (1px) and an `outline-<colour>`, " +
          "drawn inside the box (`state-ring-gap` for a gap before the fill), on the box the user sees — " +
          "a component's own box through a prop, never a wrapper around it. A box AROUND other content " +
          "(a drop target round a row, a frame over an image) draws `<Ring>` (css/ring) as its last " +
          "child instead, over its children; a glow around something with no inside (a dot, a knob, a " +
          "thin line) is `<Halo>` (css/halo), which reserves its spread as layout room. A badge or dot " +
          "overhanging what it is cut out of takes `cutout-thin` / `cutout-medium` / `cutout-regular` " +
          "(a ring in the surface's ground); a box dimming everything around it, `spotlight`. A class constant is judged " +
          "on its own: keep a `ring-inset` / `-outline-offset-*` in the same string as its ring. " +
          "Last resort, for a ring nothing can clip: // eslint-disable-next-line ui-kit/no-outside-ring -- <why nothing clips it>.",
        styleRing:
          "`{{text}}` draws a ring outside the box. A zero-blur spread box-shadow and an outline at an " +
          "offset ≥ 0 paint past the border, so a scroller or any clipping ancestor cuts them. Draw it " +
          "inside: `inset 0 0 0 Npx <colour>`, or an outline with a negative `outline-offset` (-N, its " +
          "width) — or, in a class, `state-ring` (focus needs nothing: the base ring); a box around other " +
          "content draws `<Ring>` (css/ring) over its children (in a CSS string no component reaches, " +
          "`overContentRingCss` from css/ring/core), a glow around something with no inside " +
          "(a dot, a knob, a thin line) is `<Halo>` (css/halo), and a badge cut out of what it overhangs, " +
          "ui-kit's `cutout-*` class. " +
          "For a ring nothing can clip: in a style object, // eslint-disable-next-line ui-kit/no-outside-ring -- <why nothing clips it>; " +
          "in CSS held in a string, a CSS comment whose text is `outside-ring: <why nothing clips it>` directly before the declaration (it vouches for that one declaration).",
        staleMarker:
          "This `outside-ring:` marker vouches for no outside ring: the declaration right after it draws none (moved, or drawn inside since). Delete it.",
        markerNoReason:
          "This `outside-ring:` marker does not say why nothing clips the ring: write the reason after the colon.",
      },
    },
    defaultOptions: [],
    create(context) {
      // Strings a class context reached (directly or through a same-file
      // alias): judged there, with the element's other classes.
      const judged = new Set<TSESTree.Node>();
      const strings: (TSESTree.Literal | TSESTree.TemplateLiteral)[] = [];

      function classContext(node: TSESTree.Node, values: TSESTree.Node[]) {
        const found: { token: string; node: TSESTree.Node }[] = [];
        for (const v of values) collectTokenNodes(context.sourceCode, v, found);
        for (const f of found) judged.add(f.node);
        const token = outsideRingClass(found.map((f) => f.token));
        if (token !== undefined) reportClass(context, node, token);
      }

      return {
        JSXAttribute(node) {
          if (!isClassContext(node, CLASS_ATTRS, CLASS_BUILDERS)) return;
          classContext(node, node.value ? [node.value] : []);
        },
        CallExpression(node) {
          if (!isClassContext(node, CLASS_ATTRS, CLASS_BUILDERS)) return;
          classContext(node, node.arguments);
        },
        Literal(node) {
          if (typeof node.value === "string") strings.push(node);
        },
        TemplateLiteral(node) {
          strings.push(node);
        },
        ObjectExpression(node) {
          const options: { prop: string; values: string[] }[] = [];
          const at: TSESTree.Node[] = [];
          for (const p of node.properties) {
            if (p.type !== "Property" || p.computed) continue;
            const prop = cssProp(p.key);
            if (!prop || !STYLE_PROPS.has(prop)) continue;
            const values = styleTexts(context.sourceCode, p.value);
            if (values.length === 0) continue;
            at.push(p);
            options.push({ prop, values });
          }
          if (options.length === 0) return;
          for (const decls of combinations(options)) {
            const ring = outsideRingInBlock(decls);
            if (!ring) continue;
            context.report({
              node: at[ring.index]!,
              messageId: "styleRing",
              data: { text: ring.text },
            });
            return;
          }
        },
        "Program:exit"() {
          for (const node of strings) {
            // A string inside a class context, or reached from one, was judged there.
            let up: TSESTree.Node | undefined = node;
            let inClass = false;
            while (up) {
              if (
                judged.has(up) ||
                isClassContext(up, CLASS_ATTRS, CLASS_BUILDERS)
              ) {
                inClass = true;
                break;
              }
              up = up.parent;
            }
            // A style object's value is the ObjectExpression visitor's.
            const parent = node.parent;
            const styleValue =
              parent?.type === "Property" &&
              parent.value === node &&
              STYLE_PROPS.has(cssProp(parent.key) ?? "");
            if (styleValue) continue;
            const text =
              node.type === "Literal"
                ? String(node.value)
                : node.type === "TemplateLiteral"
                  ? node.quasis
                      .map((q) => q.value.cooked ?? "")
                      .join(" var(--hole) ")
                  : "";
            if (
              !inClass &&
              !(node.type === "TemplateLiteral" && judgedQuasis(node))
            ) {
              const token = outsideRingClass(text.split(/\s+/).filter(Boolean));
              if (token !== undefined) {
                reportClass(context, node, token);
                continue;
              }
            }
            if (
              !/box-shadow|outline|outside-ring:/.test(text) ||
              !text.includes(":")
            )
              continue;
            judgeCssString(node);
          }

          /**
           * CSS held in a string, judged per declaration like a stylesheet:
           * each ring no `/* outside-ring: <why> *\/` marker vouches for is
           * reported on its own line, so a disable comment above a long CSS
           * string cannot vouch for every ring inside it.
           */
          function judgeCssString(
            node: TSESTree.Literal | TSESTree.TemplateLiteral,
          ) {
            // The string as it is decoded (escapes resolved, as the CSS will
            // read it), each piece with where it starts in the file. A piece
            // written with escapes maps every index to its start: its decoded
            // offsets are not source offsets.
            const piece = (text: string, raw: string, at: number) => ({
              text,
              at,
              exact: text === raw,
            });
            const pieces =
              node.type === "Literal"
                ? [
                    piece(
                      String(node.value),
                      node.raw.slice(1, -1),
                      node.range[0] + 1,
                    ),
                  ]
                : node.quasis.map((q) =>
                    piece(q.value.cooked ?? "", q.value.raw, q.range[0] + 1),
                  );
            const HOLE = " var(--hole) ";
            let joined = "";
            const starts: number[] = [];
            for (const [i, p] of pieces.entries()) {
              if (i > 0) joined += HOLE;
              starts.push(joined.length);
              joined += p.text;
            }
            const sourceIndex = (index: number) => {
              let i = starts.length - 1;
              while (i > 0 && starts[i]! > index) i--;
              const p = pieces[i]!;
              if (!p.exact) return p.at;
              return p.at + Math.min(index - starts[i]!, p.text.length);
            };
            const locAt = (index: number, length: number) => ({
              start: context.sourceCode.getLocFromIndex(sourceIndex(index)),
              end: context.sourceCode.getLocFromIndex(
                sourceIndex(index + length),
              ),
            });
            const verdict = judgeCssRings(joined);
            for (const ring of verdict.unvouched)
              context.report({
                loc: locAt(ring.index, 1),
                messageId: "styleRing",
                data: { text: ring.text },
              });
            for (const index of verdict.stale)
              context.report({
                loc: locAt(index, 1),
                messageId: "staleMarker",
              });
            for (const index of verdict.noReason)
              context.report({
                loc: locAt(index, 1),
                messageId: "markerNoReason",
              });
          }

          function judgedQuasis(t: TSESTree.TemplateLiteral): boolean {
            return t.quasis.some((q) => judged.has(q));
          }
        },
      };
    },
  });
}

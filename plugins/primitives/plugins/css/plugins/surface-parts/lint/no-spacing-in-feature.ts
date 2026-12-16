import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESTree } from "@typescript-eslint/utils";
import type { LintToolkit } from "@plugins/framework/plugins/tooling/plugins/lint/core";

const createRule = lintRuleCreator(import.meta.url);

/**
 * Feature code writes no spacing
 * (research/2026-11-27-global-surface-parts.md, "Enforcement").
 *
 * The edge of a surface is the surface's (`primitives/css/surface-parts`): a
 * surface owns its bars and its body's inset, and content inside it lands on
 * the region's `text` edge by doing nothing.
 * So outside `plugins/primitives` and `plugins/ui` (which exempt themselves:
 * they are where spacing is owned), a file states no inset of its own:
 *
 *   - no padding class (`p-*`, `px-*`, `pl-*`, …, any value: `px-md`,
 *     `p-card`, `px-chrome`);
 *   - no margin class (`m-*`, `mx-auto`, `-mt-2`, the `my-flow-*` roles) and
 *     no `space-x-*` / `space-y-*`;
 *   - no placement class of the edge protocol (`part-at-text`, any
 *     `part-at-*`): a placement is how a primitive or a declared local part
 *     stands on a surface's edge, and it pads; and no `part-inset-*` (a box
 *     that is a region at its own step: debt, written by the files that had
 *     one before);
 *   - no `part-owed-keep` (a padded box keeping the surface's inset owed
 *     inside it: a double inset stated by hand);
 *   - no `<Inset>`, no `insetClass()`;
 *   - no `padding*` / `margin*` key in a `style` object.
 *
 * NOT seen, each a known way an inset still gets written: a class that pads
 * without a padding name (the control panel's `cp-*`, `menu-field`); a
 * spacing prop of a primitive (`<Card padding>`, `<PopoverContent padding>`
 * — those props go when their primitive moves onto parts); a `style` object that is not written inline; a class built from a
 * template. A per-site `eslint-disable` of this rule is not counted anywhere
 * either.
 *
 * A `rail-*` class and `railClass()` are refused by a rule of their own,
 * `rail/no-rail-in-feature`, with its own debt list: a debt entry of this
 * rule (a file of hand-written content padding) does not let a rail class in.
 *
 * `gap` is not spacing in this sense: it has one owner by construction (the
 * container) and stays (`<Stack gap>`, `gap-*`).
 *
 * Padding in a plugin's own `.css` file is the same rule, held by the check
 * `surface-parts:no-spacing-in-feature-css` (ESLint does not read CSS).
 *
 * No flaw: a host element's `className` is a string TSX cannot type, so what
 * feature code may not write there is linted rather than designed away. The
 * parts themselves are the designed-away half: they take no `className`.
 *
 * Three ways through, in order of preference: put the content in a surface
 * (it then needs no inset); a component that needs an inset of its own is a
 * local part, declared in the plugin's `exempt/index.ts`
 * (`kind: "local-part"`); an app not migrated yet carries `kind: "debt"`
 * entries, which a check keeps from growing
 * (`surface-parts:debt-only-shrinks`). Shared components (DataView, Grid,
 * Scroll, hover reveal, IconButton) come before a local part.
 */
const PAD = /^p(?:[xytrblse]|bs|be)?-./;
const MARGIN = /^-?m(?:[xytrblse]|bs|be)?-./;
/** An arbitrary property: `[padding:4px]`, `[margin-inline:auto]`. */
const ARBITRARY = /(?:^|:)\[(?:padding|margin)[a-z-]*:/;
const SPACE = /^-?space-[xy]-./;
/** A placement of the surface parts' edge protocol (`part-at-text`), or a
 *  region at its own step (`part-inset-md`). */
const PLACEMENT = /^part-(at|inset)-./;
/**
 * `part-owed-keep`: a padded box saying the surface's inset is still owed
 * inside it, so a follower there pays on top of the box's padding.
 * Compensates for: a padding utility cannot tell room around content from the
 * surface's inset, so one site states it by hand (the companions' panel:
 * task-1795999952-4462c1). Feature code never writes it: a surface owns its
 * edge, and a padder clears what is owed.
 */
const OWED_KEEP = /^part-owed-keep$/;

/** `padding`, `paddingInline`, `marginTop`, `padding-left`, … as an object key. */
const STYLE_KEY = /^(?:padding|margin)(?:$|[A-Z-])/;

const SPACING_CALLS = new Set(["insetClass"]);

function kindOf(token: string): string | null {
  if (PAD.test(token)) return "a padding class";
  if (MARGIN.test(token)) return "a margin class";
  if (SPACE.test(token)) return "a space-between class";
  if (PLACEMENT.test(token))
    return token.startsWith("part-inset-")
      ? "a region at its own step (debt: a new box states a surface, never a part-inset-* class)"
      : "a placement of the edge protocol (private to primitives and local parts)";
  if (OWED_KEEP.test(token))
    return "part-owed-keep (it makes a follower pay the surface's inset on top of this box's padding; put the content in a surface instead)";
  return null;
}

function keyName(key: TSESTree.Property["key"]): string | null {
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return null;
}

export default function buildRule({
  collectTokens,
  baseClass,
  CLASS_ATTRS,
  CLASS_BUILDERS,
}: LintToolkit) {
  return createRule({
    name: "no-spacing-in-feature",
    meta: {
      type: "problem",
      docs: {
        description:
          "Feature code states no inset: no padding or margin class, no <Inset>, no insetClass(), no padding/margin in a style object. A surface (primitives/css/surface-parts) owns its edge; a component that needs its own inset is a declared local part.",
      },
      schema: [],
      messages: {
        spacing:
          "`{{what}}` is {{kind}}: feature code states no inset. " +
          "The edge of a surface is the surface's (`Part` from @plugins/primitives/plugins/css/plugins/surface-parts/web): " +
          'a pane is `<PaneChrome layout="flow | page | fill" toolbar footer>` (it renders the pane part itself: never write `<Part.Pane>`), ' +
          "the body of a popover, menu, sidebar or floating card is a `Part.Panel`, a card is a `Part.Card` (`SectionCard` and detail-sections draw one). " +
          "A block that must reach the surface's edge (a DataView, a table, media) goes in `Part.Full`; a state in place of a pane's whole body goes in `Part.StandIn`. " +
          "Inside a surface, content lands on the text edge by doing nothing, and the space between blocks is the container's `gap` (`<Stack gap>`). " +
          'Draw content with a shared component first: records as cards or rows are a DataView (gallery: cover, title, line2, hover actions, a primary round action; list; masonry), a card grid is `<Grid minCellWidth>`, a sideways strip `<Scroll axis="x">`, hover controls `useHoverReveal` / `hoverRevealTarget`, a round icon button `<IconButton shape="pill">`, a tinted note, tile or hero `<Part.Card wash>` (more: the exhibits catalog and each plugin\'s CLAUDE.md reference). ' +
          "Only a component none of them draws that needs an inset of its own (a row, a note, a tile) is a local part, naming what was tried in `tried`: " +
          'a file of its own, declared in this plugin\'s exempt/index.ts (`kind: "local-part"`, `part: "<Name>"`, and `tried`: the shared parts you weighed, each with what it lacks). ' +
          "Do not write a `rail-*` class to get the inset back: the rail is private to primitives (rail/no-rail-in-feature). " +
          "Recipes to copy: the `surface-parts/recipe-*` exhibits. See plugins/primitives/plugins/css/plugins/surface-parts/CLAUDE.md.",
      },
    },
    defaultOptions: [],
    create(context) {
      function report(node: TSESTree.Node, what: string, kind: string) {
        context.report({ node, messageId: "spacing", data: { what, kind } });
      }

      function checkTokens(node: TSESTree.Node, tokens: Set<string>) {
        for (const token of tokens) {
          // Read on the whole token: the base-class split cuts an arbitrary
          // property at its own colon.
          if (ARBITRARY.test(token)) {
            report(node, token, "an arbitrary padding or margin property");
            continue;
          }
          const c = baseClass(token);
          const kind = kindOf(c);
          if (kind !== null) report(node, c, kind);
        }
      }

      return {
        JSXAttribute(node) {
          if (node.name.type !== "JSXIdentifier") return;
          if (CLASS_ATTRS.test(node.name.name)) {
            const tokens = new Set<string>();
            collectTokens(context.sourceCode, node.value, tokens);
            checkTokens(node, tokens);
            return;
          }
          if (
            node.name.name === "style" &&
            node.value?.type === "JSXExpressionContainer" &&
            node.value.expression.type === "ObjectExpression"
          ) {
            for (const prop of node.value.expression.properties) {
              if (prop.type !== "Property") continue;
              const name = keyName(prop.key);
              if (name !== null && STYLE_KEY.test(name)) {
                report(prop, name, "an inset in a style object");
              }
            }
          }
        },
        JSXOpeningElement(node) {
          const name =
            node.name.type === "JSXIdentifier"
              ? node.name.name
              : node.name.type === "JSXMemberExpression"
                ? node.name.property.name
                : null;
          if (name === "Inset") report(node, "<Inset>", "a padding box");
        },
        CallExpression(node: TSESTree.CallExpression) {
          const called =
            node.callee.type === "Identifier"
              ? node.callee.name
              : node.callee.type === "MemberExpression" &&
                  node.callee.property.type === "Identifier"
                ? node.callee.property.name
                : null;
          if (called !== null && SPACING_CALLS.has(called)) {
            report(node, `${called}()`, "a padding class helper");
            return;
          }
          if (node.callee.type !== "Identifier") return;
          if (!CLASS_BUILDERS.has(node.callee.name)) return;
          // Inside a class attribute the attribute's own walk already read
          // this call's tokens.
          for (
            let p: TSESTree.Node | undefined = node.parent;
            p != null;
            p = p.parent
          ) {
            if (
              p.type === "JSXAttribute" &&
              p.name.type === "JSXIdentifier" &&
              CLASS_ATTRS.test(p.name.name)
            )
              return;
          }
          const tokens = new Set<string>();
          for (const arg of node.arguments)
            collectTokens(context.sourceCode, arg, tokens);
          checkTokens(node, tokens);
        },
      };
    },
  });
}

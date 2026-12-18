import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESTree } from "@typescript-eslint/utils";

const createRule = lintRuleCreator(import.meta.url);

/**
 * A swap of two contents is ONE `FoldSwap`, never two folds side by side.
 *
 * Two folds swapping contents in one place (`<FoldMotion open={!open}>` the
 * summary, `<FoldMotion {...contentProps}>` the full content) run on two
 * clocks: an unfold starts gentler than a fold-away, and content that sizes
 * itself late (a fitted frame) is 0 px when it starts. Their sum dips below
 * both ends for a frame or more, and with the scroller at 0 (nothing to
 * scroll by) what the reader pressed below them moves
 * (report-1797546289-kp5nv1, task-1797562584-w9plzd). `FoldSwap` tweens the
 * one box between the two heights.
 *
 * Syntactic: a JSX element (or fragment) whose children hold two or more
 * folds (`FoldMotion`, `PinnedFold`, `CollapsibleContent`) where at least one
 * writes its own `open` and the folds' open states are not all the same
 * written expression. Several folds on the SAME state (regions of one
 * trigger, spread from `partProps`) pass.
 *
 * Compensates for: `FoldMotion` takes any `open`, so two of them can be
 * written as a pair and no type sees the pair (task-1797562584-w9plzd). A
 * pair split across components escapes it; `kind="state"` — the usual mark
 * of a swapped-in state — exists only on `FoldSwap`, so that spelling is a
 * type error.
 */

const FOLDS = new Set(["FoldMotion", "PinnedFold", "CollapsibleContent"]);

type MessageIds = "foldPair";

/** The fold's open state as written: its `open` attribute's source, `{…}` for one only spread, null for a non-fold. */
function openOf(
  el: TSESTree.JSXElement,
  text: (node: TSESTree.Node) => string,
): string | null {
  const name = el.openingElement.name;
  if (name.type !== "JSXIdentifier" || !FOLDS.has(name.name)) return null;
  if (name.name === "CollapsibleContent") return "{context}";
  for (const attr of el.openingElement.attributes) {
    if (
      attr.type === "JSXAttribute" &&
      attr.name.type === "JSXIdentifier" &&
      attr.name.name === "open"
    ) {
      const value = attr.value;
      if (value?.type === "JSXExpressionContainer")
        return text(value.expression).replace(/\s+/g, " ");
      return value === null ? "true" : text(value);
    }
  }
  return "{spread}";
}

export default createRule<[], MessageIds>({
  name: "no-fold-pair",
  meta: {
    type: "problem",
    docs: {
      description:
        "Two folds side by side on different open states are a swap: write one <FoldSwap open closed={…}>{…}</FoldSwap>, whose box tweens once between the two contents' heights.",
    },
    schema: [],
    messages: {
      foldPair:
        "These folds swap two contents in one place on two clocks (an unfold starts gentler than a " +
        "fold-away; content that sizes itself late is 0 px when it starts), so the layout dips below " +
        "both ends on the way and what the reader pressed below it moves. Write ONE swap: " +
        "`<FoldSwap {...contentProps} closed={summary}>{full}</FoldSwap>` (a `PinnedFold` takes " +
        "`closed` too). See plugins/primitives/plugins/collapsible/CLAUDE.md.",
    },
  },
  defaultOptions: [],
  create(context) {
    const text = (node: TSESTree.Node) => context.sourceCode.getText(node);
    const check = (children: TSESTree.JSXChild[]) => {
      const folds: { el: TSESTree.JSXElement; open: string }[] = [];
      for (const child of children) {
        if (child.type !== "JSXElement") continue;
        const open = openOf(child, text);
        if (open !== null) folds.push({ el: child, open });
      }
      if (folds.length < 2) return;
      const written = folds.filter((f) => !f.open.startsWith("{"));
      if (written.length === 0) return;
      if (new Set(folds.map((f) => f.open)).size === 1) return;
      context.report({
        node: folds[1]!.el.openingElement,
        messageId: "foldPair",
      });
    };
    return {
      JSXElement: (node: TSESTree.JSXElement) => check(node.children),
      JSXFragment: (node: TSESTree.JSXFragment) => check(node.children),
    };
  },
});

import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESTree } from "@typescript-eslint/utils";

const createRule = lintRuleCreator(import.meta.url);

/** The pointer types whose raw comparison misses a mouse acting as a finger. */
const ASKED = new Set(["touch", "mouse"]);

const INPUT_MODE = "@plugins/primitives/plugins/dom/plugins/input-mode/web";
const GESTURES = "@plugins/primitives/plugins/dom/plugins/gestures/web";

/** `x.pointerType`, `x?.pointerType`, `x["pointerType"]` or a bare `pointerType`. */
function isPointerType(node: TSESTree.Node): boolean {
  if (node.type === "Identifier") return node.name === "pointerType";
  if (node.type === "ChainExpression") return isPointerType(node.expression);
  if (node.type !== "MemberExpression") return false;
  const p = node.property;
  return (
    (p.type === "Identifier" && !node.computed && p.name === "pointerType") ||
    (p.type === "Literal" && p.value === "pointerType")
  );
}

function isAskedLiteral(node: TSESTree.Node | null): boolean {
  return (
    node?.type === "Literal" &&
    typeof node.value === "string" &&
    ASKED.has(node.value)
  );
}

/**
 * No flaw: `pointerType` is the DOM's own field, so no API of ours can stop
 * it being read. A guard on the direct comparison only (an alias or an
 * `includes` slips by); a gesture that owns a press has the rung-1 path,
 * gestures' `onFingerPress`, which never shows it a pointerType. The rule makes every reader say which question it asks —
 * a finger (a touch, or a mouse while Touch mode makes it one) or the
 * physical device — since the raw comparison answers the second and is
 * nearly always meant as the first (the map's one-finger zoom ignored a
 * mouse in desktop Mobile view).
 */
export default createRule({
  name: "no-raw-pointer-type",
  meta: {
    type: "problem",
    docs: {
      description:
        'Disallow comparing pointerType to "touch" / "mouse" outside primitives/dom/input-mode.',
    },
    schema: [],
    messages: {
      raw:
        'Comparing `pointerType` to "{{type}}" misses a mouse acting as a finger (Touch mode On, or Auto in Mobile view). ' +
        `Ask which you mean, from ${INPUT_MODE}: \`isFingerPointer(pointerType)\` — how the app answers a finger (no hover, hold to drag, a tap that reveals); ` +
        "`isPhysicalTouch(pointerType)` — what the browser itself does only for a real touchscreen (touch events, touch-action panning, implicit capture). " +
        `A gesture taking over a press: \`onFingerPress\` from ${GESTURES}; a long-press menu: \`isFingerContextMenu\`.`,
    },
  },
  defaultOptions: [],
  create(context) {
    const report = (node: TSESTree.Node, literal: TSESTree.Node): void => {
      context.report({
        node,
        messageId: "raw",
        data: { type: String((literal as TSESTree.Literal).value) },
      });
    };
    return {
      BinaryExpression(node) {
        if (!["===", "!==", "==", "!="].includes(node.operator)) return;
        if (isPointerType(node.left) && isAskedLiteral(node.right))
          report(node, node.right);
        else if (isPointerType(node.right) && isAskedLiteral(node.left))
          report(node, node.left);
      },
      SwitchStatement(node) {
        if (!isPointerType(node.discriminant)) return;
        for (const c of node.cases)
          if (c.test !== null && isAskedLiteral(c.test)) report(c, c.test);
      },
    };
  },
});

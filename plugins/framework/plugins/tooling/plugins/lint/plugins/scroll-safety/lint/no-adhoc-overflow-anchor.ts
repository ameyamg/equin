import type { TSESTree } from "@typescript-eslint/utils";
import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";

const createRule = lintRuleCreator(import.meta.url);

/**
 * No flaw: `overflow-anchor` is a plain CSS property, and a style object or a
 * class string can always spell it — no API can take the spelling away. So the
 * one writer is guarded instead: the scroll owner turns the browser's anchoring
 * off while it holds a claim, and a region the owner keeps by its rows says so
 * by rendering auto-scroll's `OwnerAnchored` (the one sanctioned static write).
 * A second writer turns anchoring off (or on) under the owner, and the two
 * disagree about which box holds the reader (task-1797538775-gp8lt5).
 */
export default createRule({
  name: "no-adhoc-overflow-anchor",
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow writing `overflow-anchor` outside the scroll owner — the " +
        "browser's scroll anchoring on an owned scroller is the owner's to " +
        "switch.",
    },
    schema: [],
    messages: {
      adhocOverflowAnchor:
        "`overflow-anchor` is written only by the scroll owner " +
        "(`@plugins/primitives/plugins/dom/plugins/auto-scroll/web`): it turns " +
        "the browser's anchoring off while it holds a claim. A region whose " +
        "rows the owner keeps renders `<OwnerAnchored>`; anything else is a " +
        "second scroll writer.",
    },
  },
  defaultOptions: [],
  create(context) {
    const report = (node: TSESTree.Node) =>
      context.report({ node, messageId: "adhocOverflowAnchor" });
    // CSS text or a Tailwind arbitrary property: the property and its colon.
    const writesInText = (text: string) => /overflow-anchor\s*:/i.test(text);
    return {
      // `{ overflowAnchor: "none" }` / `{ "overflow-anchor": … }` as a style:
      // a string value, or any value inside a JSX `style={{ … }}`. A data key
      // of that name (a trace field carrying the value read) is no write.
      Property(node) {
        const key = node.key;
        const named =
          (key.type === "Identifier" && key.name === "overflowAnchor") ||
          (key.type === "Literal" &&
            (key.value === "overflowAnchor" ||
              key.value === "overflow-anchor"));
        if (!named) return;
        const value = node.value;
        const literal =
          (value.type === "Literal" && typeof value.value === "string") ||
          value.type === "TemplateLiteral";
        const object = node.parent;
        const container = object?.parent;
        const inStyleAttr =
          container?.type === "JSXExpressionContainer" &&
          container.parent?.type === "JSXAttribute" &&
          container.parent.name.type === "JSXIdentifier" &&
          container.parent.name.name === "style";
        if (literal || inStyleAttr) report(node);
      },
      // `el.style.overflowAnchor = …`
      AssignmentExpression(node) {
        const left = node.left;
        if (
          left.type === "MemberExpression" &&
          !left.computed &&
          left.property.type === "Identifier" &&
          left.property.name === "overflowAnchor"
        ) {
          report(node);
        }
      },
      // `style.setProperty("overflow-anchor", …)`
      CallExpression(node) {
        const callee = node.callee;
        const first = node.arguments[0];
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.type === "Identifier" &&
          callee.property.name === "setProperty" &&
          first?.type === "Literal" &&
          first.value === "overflow-anchor"
        ) {
          report(node);
        }
      },
      // A Tailwind arbitrary-property class `[overflow-anchor:none]`, CSS text.
      Literal(node) {
        if (typeof node.value === "string" && writesInText(node.value)) {
          report(node);
        }
      },
      TemplateElement(node) {
        if (writesInText(node.value.raw)) report(node);
      },
    };
  },
});

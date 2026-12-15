import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESTree } from "@typescript-eslint/utils";

const createRule = lintRuleCreator(import.meta.url);

/**
 * Every portal is a focus scope. React context crosses a portal, so a
 * `FocusGroup` drawn in a sheet, a window or a menu joined the group of the
 * page it was opened from: Home in it focused an item under the overlay.
 * Scoping each surface by hand left the next one exposed (the sheets, the
 * windows, the overlays were missed when the popovers were fixed).
 *
 * The scope lives at the portal. Two spellings of a portal exist, and both
 * are held here:
 *
 * - react-dom's `createPortal` — refused; focus-group/boundary's
 *   `createPortal` (same arguments) is the one to call, its content always
 *   in a `FocusBoundary`.
 * - a base-ui `<X.Portal>` (ui-kit's popover, menu, select, dialog, sheet,
 *   tooltip) — its one child must be a `<FocusBoundary>`; base-ui renders
 *   the portal itself, so the scope cannot be inside it.
 *
 * No flaw: React lets context cross a portal by design, and a third-party
 * portal component cannot be made to start a scope; this rule is what keeps
 * every portal site on the scoped spelling.
 */

const BOUNDARY = "FocusBoundary";

/** `<X.Portal>`, or a `Portal` imported from base-ui under a bare name. */
function isPortalTag(
  name: TSESTree.JSXTagNameExpression,
  bareBaseUiPortals: ReadonlySet<string>,
): boolean {
  if (name.type === "JSXMemberExpression")
    return name.property.name === "Portal";
  return name.type === "JSXIdentifier" && bareBaseUiPortals.has(name.name);
}

function meaningfulChildren(el: TSESTree.JSXElement): TSESTree.JSXChild[] {
  return el.children.filter(
    (c) =>
      !(c.type === "JSXText" && c.value.trim() === "") &&
      !(
        c.type === "JSXExpressionContainer" &&
        c.expression.type === "JSXEmptyExpression"
      ),
  );
}

function isBoundaryElement(child: TSESTree.JSXChild | undefined): boolean {
  return (
    child?.type === "JSXElement" &&
    child.openingElement.name.type === "JSXIdentifier" &&
    child.openingElement.name.name === BOUNDARY
  );
}

export default createRule({
  name: "portal-is-a-focus-scope",
  meta: {
    type: "problem",
    docs: {
      description:
        "Every portal is a focus scope: no react-dom createPortal outside focus-group/boundary, and a base-ui <X.Portal>'s one child is a <FocusBoundary>.",
    },
    schema: [],
    messages: {
      rawCreatePortal:
        "react-dom's `createPortal` is refused: its content would join the focus group of the tree it is rendered from (React context crosses a portal), so the arrow keys in a sheet or menu walk the page behind it. " +
        "Import `createPortal` from @plugins/primitives/plugins/dom/plugins/focus-group/plugins/boundary/web instead — same arguments, its content a focus scope of its own.",
      unscopedPortal:
        "A `<X.Portal>`'s content must be a focus scope: make its one child `<FocusBoundary>` (@plugins/primitives/plugins/dom/plugins/focus-group/plugins/boundary/web), the portal's content inside it. " +
        "React context crosses a portal, so without it a list in this surface joins the arrow-key walk of the page behind it.",
    },
  },
  defaultOptions: [],
  create(context) {
    const bareBaseUiPortals = new Set<string>();
    // Local names bound to react-dom itself (`import * as RD`, `import RD`).
    const reactDomNames = new Set<string>();
    const isReactDom = (node: TSESTree.Node): boolean =>
      node.type === "Identifier" &&
      (reactDomNames.has(node.name) || /^react-?dom$/i.test(node.name));
    return {
      ImportDeclaration(node) {
        if (node.source.value.startsWith("@base-ui/")) {
          for (const spec of node.specifiers) {
            if (
              spec.type === "ImportSpecifier" &&
              spec.imported.type === "Identifier" &&
              /Portal$/.test(spec.imported.name)
            )
              bareBaseUiPortals.add(spec.local.name);
          }
          return;
        }
        if (node.source.value !== "react-dom") return;
        for (const spec of node.specifiers) {
          if (
            spec.type === "ImportNamespaceSpecifier" ||
            spec.type === "ImportDefaultSpecifier"
          ) {
            reactDomNames.add(spec.local.name);
          } else if (
            spec.imported.type === "Identifier" &&
            spec.imported.name === "createPortal"
          ) {
            context.report({ node: spec, messageId: "rawCreatePortal" });
          }
        }
      },
      ExportNamedDeclaration(node) {
        // `export { createPortal } from "react-dom"`.
        if (node.source?.value !== "react-dom") return;
        for (const spec of node.specifiers) {
          if (
            spec.local.type === "Identifier" &&
            spec.local.name === "createPortal"
          )
            context.report({ node: spec, messageId: "rawCreatePortal" });
        }
      },
      VariableDeclarator(node) {
        // `const { createPortal } = ReactDOM`.
        if (node.id.type !== "ObjectPattern" || node.init === null) return;
        if (!isReactDom(node.init)) return;
        for (const prop of node.id.properties) {
          if (
            prop.type === "Property" &&
            !prop.computed &&
            prop.key.type === "Identifier" &&
            prop.key.name === "createPortal"
          )
            context.report({ node: prop, messageId: "rawCreatePortal" });
        }
      },
      MemberExpression(node) {
        // `ReactDOM.createPortal(…)` through a namespace or default import.
        if (
          !node.computed &&
          node.property.type === "Identifier" &&
          node.property.name === "createPortal" &&
          isReactDom(node.object)
        ) {
          context.report({ node, messageId: "rawCreatePortal" });
        }
      },
      JSXElement(node) {
        if (!isPortalTag(node.openingElement.name, bareBaseUiPortals)) return;
        // JSX children win over a spread's or an attribute's `children`, so
        // only the element's own children decide.
        const kids = meaningfulChildren(node);
        if (kids.length !== 1 || !isBoundaryElement(kids[0])) {
          context.report({
            node: node.openingElement,
            messageId: "unscopedPortal",
          });
        }
      },
    };
  },
});

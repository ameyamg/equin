import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESTree } from "@typescript-eslint/utils";

const createRule = lintRuleCreator(import.meta.url);

/**
 * A disclosure trigger comes only from the primitive that folds its content.
 *
 * `aria-expanded` is what makes an element a disclosure trigger. Written by
 * hand, it promises a fold that nothing holds to account: the content may be
 * gated with no motion, in another component, in another file — the
 * Flashcards deck card had its trigger in a child and its gate in the parent,
 * and the data-flow rule `collapsible/no-unanimated-disclosure` (one component
 * at a time) saw nothing. The primitives that fold hand the trigger out
 * instead: `useCollapsible`'s trigger bags (block folds, `FoldMotion`) and
 * `useRowFold().disclosure(key)` / `RowFoldColumn` (flat-list folds). A trigger
 * spread from one of them names a fold the primitive draws.
 *
 * So this rule is SYNTACTIC, with no data flow and so no component boundary to
 * miss. It rejects, anywhere outside the files that own a trigger:
 *
 *   - `aria-expanded` as a JSX attribute — on ANY element, a host tag or a
 *     component (`<Button aria-expanded>` forwards it to a button). No tag
 *     gate: a tag allowlist fails open (see `theme-boundary/no-adhoc-theme-scope`);
 *   - `"aria-expanded"` as an object-literal key (a props bag built by hand,
 *     computed `["aria-expanded"]` too) — never a destructuring pattern, a
 *     type member, or a read (`bag["aria-expanded"]`);
 *   - `el.setAttribute("aria-expanded", …)` / `toggleAttribute`, and the
 *     reflected `ariaExpanded` (assigned, or an object key) — an imperative
 *     scene;
 *   - a native `<details>` — the browser's own disclosure, opened and closed
 *     in one frame.
 *
 * A POPUP is not a fold, and passes: the same element (or the same object)
 * carries `aria-haspopup` with any value but `false` / `undefined`, or
 * `role="combobox"`. Only what is written on the element counts: a popup bag
 * spread onto it does not (spell `aria-haspopup` beside the attribute).
 * Its content is a portal with its own motion (a menu, a listbox, a dialog).
 *
 * Never reported, as they write no trigger: Tailwind's `aria-expanded:`
 * variants, `[aria-expanded=…]` selectors, `getAttribute("aria-expanded")`.
 *
 * The owners self-exempt per file (`kind: "sanctioned"`, in their own
 * `exempt/index.ts`): collapsible's hook and compound, `css/row`'s
 * `SectionHeaderRow`, row-fold, the data-view fold rows, the floating action's
 * hover disclosure, the website iceberg's own imperative scene. A feature
 * site not migrated yet is `kind: "debt"`, naming the task that moves it onto
 * a primitive.
 *
 * No flaw: JSX accepts any ARIA attribute on any host element and the DOM lets
 * any code set one, so no API can withhold `aria-expanded` from a feature —
 * the primitives can only offer the right spelling, and this rule refuses the
 * other one.
 */

type MessageIds = "adhocTrigger" | "nativeDetails";

const ATTR = "aria-expanded";

/** `false`, `"false"` or `undefined`: an `aria-haspopup` that opens no popup. */
function isNoPopup(node: TSESTree.Node | null | undefined): boolean {
  if (node == null) return false;
  if (node.type === "Identifier") return node.name === "undefined";
  return (
    node.type === "Literal" &&
    (node.value === false || node.value === "false" || node.value === null)
  );
}

/** A string literal or a template with no expressions, as its text. */
function staticString(node: TSESTree.Node | undefined): string | null {
  if (node?.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (
    node?.type === "TemplateLiteral" &&
    node.expressions.length === 0 &&
    node.quasis.length === 1
  ) {
    return node.quasis[0]!.value.cooked;
  }
  return null;
}

/** The JSX attribute's value as an expression node (`"x"` or `{x}`), or null
 *  for a bare attribute (`<a aria-haspopup>` — true). */
function jsxValue(attr: TSESTree.JSXAttribute): TSESTree.Node | null {
  const v = attr.value;
  if (v == null) return null;
  if (v.type === "JSXExpressionContainer") return v.expression;
  return v;
}

function jsxAttr(
  el: TSESTree.JSXOpeningElement,
  name: string,
): TSESTree.JSXAttribute | undefined {
  return el.attributes.find(
    (a): a is TSESTree.JSXAttribute =>
      a.type === "JSXAttribute" &&
      a.name.type === "JSXIdentifier" &&
      a.name.name === name,
  );
}

function isComboboxLiteral(node: TSESTree.Node | null | undefined): boolean {
  return node != null && node.type === "Literal" && node.value === "combobox";
}

/** The element opens a popup, not a fold. */
function jsxIsPopup(el: TSESTree.JSXOpeningElement): boolean {
  const haspopup = jsxAttr(el, "aria-haspopup");
  if (haspopup && !isNoPopup(jsxValue(haspopup))) return true;
  const role = jsxAttr(el, "role");
  return role != null && isComboboxLiteral(jsxValue(role));
}

/** The property's static key name (`a`, `"a"`, `["a"]`), or null. */
function keyName(prop: TSESTree.Property): string | null {
  const k = prop.key;
  if (!prop.computed && k.type === "Identifier") return k.name;
  return staticString(k);
}

function objectProp(
  obj: TSESTree.ObjectExpression,
  name: string,
): TSESTree.Property | undefined {
  for (const p of obj.properties) {
    if (p.type === "Property" && keyName(p) === name) return p;
  }
  return undefined;
}

/** The object is a popup trigger's props bag, not a fold's. */
function objectIsPopup(obj: TSESTree.ObjectExpression): boolean {
  const haspopup = objectProp(obj, "aria-haspopup");
  if (haspopup && !isNoPopup(haspopup.value)) return true;
  const role = objectProp(obj, "role");
  return role != null && isComboboxLiteral(role.value);
}

function memberName(node: TSESTree.MemberExpression): string | null {
  if (!node.computed && node.property.type === "Identifier") {
    return node.property.name;
  }
  if (
    node.property.type === "Literal" &&
    typeof node.property.value === "string"
  ) {
    return node.property.value;
  }
  return null;
}

export default createRule<[], MessageIds>({
  name: "no-adhoc-disclosure-trigger",
  meta: {
    type: "problem",
    docs: {
      description:
        "A disclosure trigger (`aria-expanded`, a native `<details>`) is written only by the primitives that fold its content — useCollapsible's trigger bags and row-fold's disclosure(key). A popup (`aria-haspopup`, `role=\"combobox\"`) passes.",
    },
    schema: [],
    messages: {
      adhocTrigger:
        "A hand-written `aria-expanded` makes this a disclosure trigger no fold answers for — its content " +
        "can mount with no motion, anywhere, and nothing sees it. Take the trigger from the primitive that " +
        "folds the content: `useCollapsible()`'s `triggerProps` / `triggerControlProps` with the content in " +
        "`<FoldMotion {...contentProps}>` (one trigger, one box), or `useRowFold().disclosure(key)` / " +
        "`RowFoldColumn` (rows that come and go in a flat list). A popup is not a fold: say so on the same " +
        'element with `aria-haspopup` (or `role="combobox"`). See plugins/primitives/plugins/collapsible/CLAUDE.md.',
      nativeDetails:
        "A native `<details>` is a disclosure the browser opens and closes in one frame, with its own marker. " +
        "Use <Collapsible> + <CollapsibleTrigger> + <CollapsibleContent>, which fold with motion.",
    },
  },
  defaultOptions: [],
  create(context) {
    return {
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== ATTR) {
          return;
        }
        const el = node.parent;
        if (el.type === "JSXOpeningElement" && jsxIsPopup(el)) return;
        context.report({ node, messageId: "adhocTrigger" });
      },

      JSXOpeningElement(node: TSESTree.JSXOpeningElement) {
        if (
          node.name.type === "JSXIdentifier" &&
          node.name.name === "details"
        ) {
          context.report({ node, messageId: "nativeDetails" });
        }
      },

      Property(node: TSESTree.Property) {
        // A destructuring pattern reads the key; only a literal writes it.
        if (node.parent.type !== "ObjectExpression") return;
        const key = keyName(node);
        // `ariaExpanded` is the DOM's reflected property (`Object.assign(el, …)`).
        if (key !== ATTR && key !== "ariaExpanded") return;
        if (objectIsPopup(node.parent)) return;
        context.report({ node: node.key, messageId: "adhocTrigger" });
      },

      CallExpression(node: TSESTree.CallExpression) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression") return;
        const method = memberName(callee);
        if (method !== "setAttribute" && method !== "toggleAttribute") return;
        if (staticString(node.arguments[0]) === ATTR) {
          context.report({ node, messageId: "adhocTrigger" });
        }
      },

      AssignmentExpression(node: TSESTree.AssignmentExpression) {
        const left = node.left;
        if (
          left.type === "MemberExpression" &&
          memberName(left) === "ariaExpanded"
        ) {
          context.report({ node, messageId: "adhocTrigger" });
        }
      },
    };
  },
});

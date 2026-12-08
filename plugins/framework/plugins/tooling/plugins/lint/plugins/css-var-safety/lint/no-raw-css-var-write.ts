import type { TSESTree } from "@typescript-eslint/utils";
import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";

/**
 * A script write of a CSS custom property goes through a declared var
 * (`defineScriptVar`, primitives/css/script-var), which names its reach: who
 * reads it.
 *
 * Compensates for: a raw write (`el.style.setProperty("--x", v)`, a `"--x"`
 * key in a JSX `style`) cannot say who reads the var, and custom properties
 * inherit — so the default spelling restyles the element's whole subtree on
 * every write. Per frame on a container that is the whole container per
 * frame: the Places phone sheet's `--sheet-offset`, ~16,600 elements per
 * touch move. The declaration is the API change (a `self` var is registered
 * non-inherited); this rule guards its bypass.
 *
 * Reported:
 * - `x.setProperty(name, …)` / `x.removeProperty(name)` where `name` is a
 *   string or template starting with `--`, a same-file `const` holding one,
 *   or anything the rule cannot read (a parameter, a loop variable) — a
 *   literal non-custom property (`"transform"`) passes;
 * - a `"--…"` key in an object literal written as a style — a JSX `style`
 *   attribute's object, or one cast / typed / `satisfies` `CSSProperties` —
 *   computed keys included (`["--x" as string]`, `[NAME]` holding one).
 *
 * Not seen: a custom property in static CSS or a Tailwind class
 * (`[--x:…]`) — a declaration, not a script write; one written inside an
 * HTML string (`style="--x:…"`), through `cssText`, `setAttribute("style")`
 * or `Object.assign(el.style, …)`; a style object held in an untyped
 * variable.
 */

const createRule = lintRuleCreator(import.meta.url);

type Node = TSESTree.Node;

const HINT =
  "Declare it with `defineScriptVar({ name, reach })` from " +
  "`@plugins/primitives/plugins/css/plugins/script-var/web` and write it " +
  "through the handle (`set` / `clear`, or spread `style(value)` into a JSX " +
  'style). `reach: "self"` when only the written element reads it — it is ' +
  "registered non-inherited, so a write restyles that element alone; " +
  '`reach: "subtree", why` when descendants read it.';

/** What a name argument is, as far as one file can tell. */
type NameKind = "custom" | "other" | "unknown";

function literalKind(node: Node): NameKind | null {
  if (node.type === "Literal")
    return typeof node.value === "string" && node.value.startsWith("--")
      ? "custom"
      : "other";
  if (node.type === "TemplateLiteral") {
    const head = node.quasis[0]?.value.cooked ?? "";
    if (head.startsWith("--")) return "custom";
    if (head.length > 0) return "other";
    return "unknown";
  }
  return null;
}

function isCssPropertiesType(t: TSESTree.TypeNode | undefined): boolean {
  if (t === undefined || t.type !== "TSTypeReference") return false;
  const n = t.typeName;
  const name =
    n.type === "Identifier"
      ? n.name
      : n.type === "TSQualifiedName"
        ? n.right.name
        : "";
  return name === "CSSProperties";
}

export default createRule({
  name: "no-raw-css-var-write",
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow raw script writes of CSS custom properties — declare the var with defineScriptVar (its reach: who reads it) and write it through the handle.",
    },
    schema: [],
    messages: {
      rawSetProperty: `Raw \`{{api}}("--…")\`: a custom property inherits, so this write restyles the element's whole subtree whoever reads it. ${HINT}`,
      unknownName: `\`{{api}}\` with a name this file cannot read: if it can be a custom property, declare it (or its family, \`defineScriptVarFamily\`). ${HINT}`,
      rawStyleKey: `A \`"{{key}}"\` key in a style object: a custom property inherits, so each change restyles the element's whole subtree whoever reads it. ${HINT}`,
    },
  },
  defaultOptions: [],
  create(context) {
    const sourceCode = context.sourceCode;

    /** A name argument's kind, following a same-file const to its literal. */
    function nameKind(arg: Node): NameKind {
      const lit = literalKind(arg);
      if (lit !== null) return lit;
      if (arg.type === "Identifier") {
        let scope: ReturnType<typeof sourceCode.getScope> | null =
          sourceCode.getScope(arg);
        while (scope !== null) {
          const v = scope.set.get(arg.name);
          if (v !== undefined) {
            const def = v.defs[0];
            if (
              def?.node.type === "VariableDeclarator" &&
              def.node.init !== null &&
              def.parent?.type === "VariableDeclaration" &&
              def.parent.kind === "const"
            )
              return literalKind(def.node.init) ?? "unknown";
            return "unknown";
          }
          scope = scope.upper;
        }
      }
      return "unknown";
    }

    /** Style objects already judged (a JSX style that is also cast). */
    const judged = new Set<Node>();

    function checkStyleObject(obj: Node): void {
      let node = obj;
      while (
        node.type === "TSAsExpression" ||
        node.type === "TSSatisfiesExpression"
      )
        node = node.expression;
      if (node.type !== "ObjectExpression" || judged.has(node)) return;
      judged.add(node);
      for (const p of node.properties) {
        if (p.type !== "Property") continue;
        // A computed key — `["--x" as string]`, the usual way past
        // CSSProperties, or `[NAME]` — is read like a setProperty name.
        let key: Node = p.key;
        while (key.type === "TSAsExpression") key = key.expression;
        const custom = p.computed
          ? nameKind(key) === "custom"
          : key.type === "Literal" &&
            typeof key.value === "string" &&
            key.value.startsWith("--");
        if (custom)
          context.report({
            node: p.key,
            messageId: "rawStyleKey",
            data: {
              key: sourceCode.getText(key).replace(/^["'`]|["'`]$/g, ""),
            },
          });
      }
    }

    return {
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type !== "MemberExpression" ||
          callee.computed ||
          callee.property.type !== "Identifier"
        )
          return;
        const api = callee.property.name;
        if (api !== "setProperty" && api !== "removeProperty") return;
        const arg = node.arguments[0];
        if (arg === undefined || arg.type === "SpreadElement") return;
        const kind = nameKind(arg);
        if (kind === "other") return;
        context.report({
          node,
          messageId: kind === "custom" ? "rawSetProperty" : "unknownName",
          data: { api },
        });
      },
      JSXAttribute(node) {
        if (
          node.name.type === "JSXIdentifier" &&
          node.name.name === "style" &&
          node.value?.type === "JSXExpressionContainer" &&
          node.value.expression.type !== "JSXEmptyExpression"
        )
          checkStyleObject(node.value.expression);
      },
      TSAsExpression(node) {
        if (isCssPropertiesType(node.typeAnnotation))
          checkStyleObject(node.expression);
      },
      TSSatisfiesExpression(node) {
        if (isCssPropertiesType(node.typeAnnotation))
          checkStyleObject(node.expression);
      },
      VariableDeclarator(node) {
        if (
          node.init !== null &&
          node.id.type === "Identifier" &&
          isCssPropertiesType(node.id.typeAnnotation?.typeAnnotation)
        )
          checkStyleObject(node.init);
      },
    };
  },
});

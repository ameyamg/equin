import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";
import type { TSESLint, TSESTree } from "@typescript-eslint/utils";

const createRule = lintRuleCreator(import.meta.url);

/**
 * Disclosure content must fold with motion — the pre-landing signal for the
 * common spelling.
 *
 * The collapsible primitive animates its content (`FoldMotion`, and
 * `CollapsibleContent` over it): a close keeps the box mounted until its
 * fold-away has run. A hand-rolled `{open && <Body/>}` mounts and unmounts the
 * same content in one frame. The hooks hand out a boolean, so the gate is the
 * easy spelling; this rule refuses it where it is written next to the hook.
 *
 * WHAT IS A DISCLOSURE BOOLEAN — local data flow, no types:
 *
 *   1. `open` from `useCollapsible()` / `useCollapsibleContext()` — destructured
 *      (`const { open } = useCollapsible()`) or read off the result
 *      (`c.open`, `ctx?.open`).
 *   2. `expanded.has(…)` where `expanded` comes from `useExpandAll()`.
 *
 * WHAT IS FLAGGED — a JSX conditional whose test reads one:
 *   `x && <…>`, `a && x && <…>`, `!x && <…>`, `x && xs.map((i) => <…>)`,
 *   `x ? <…> : null`, `x ? <A/> : <B/>` (a swap: each side should fold).
 *
 * WHAT IS NOT — a conditional INSIDE the trigger itself (an element spreading
 * `triggerProps` / `triggerControlProps`, a `<CollapsibleTrigger>`, or — in the
 * primitives' own files — one carrying `aria-expanded`): a chevron or a
 * "Hide"/"View" label swap is the trigger's own chrome.
 *
 * HOW IT RELATES TO THE OTHER GUARDS. Every other source of a disclosure is
 * covered elsewhere, so this rule no longer tracks it:
 *   - a hand-written trigger (`aria-expanded`, a native `<details>`) is refused
 *     by `collapsible/no-adhoc-disclosure-trigger` — a trigger comes only from
 *     `useCollapsible`'s bags or `useRowFold().disclosure(key)`;
 *   - a gate on `open` in any spelling this rule does not follow (another
 *     component, a derived local, an early `if (!open) return`, a loading
 *     branch) is caught at run time by the collapsible's fold check (`no-fold` /
 *     `mounted-open`, `web/internal/fold-check.ts`) the first time it opens.
 * This rule only moves the common spelling from run time to lint time.
 *
 * Compensates for: `useCollapsible` / `useCollapsibleContext` / `useExpandAll`
 * hand out the open state, which chrome legitimately reads, so content can be
 * gated on it (task-1797347932-nyb2mp). Limit, shared by every guard: a toggle
 * on a plain boolean that reports its state nowhere (no trigger bag, no
 * `aria-expanded`) is invisible to this rule, the trigger rule and the fold
 * check alike.
 *
 * A genuine exception (content whose unmount must be instant) is declared by
 * the plugin that owns the file, in its `exempt/index.ts`.
 */

type MessageIds = "unanimatedDisclosure";

const HOOKS_WITH_OPEN = new Set(["useCollapsible", "useCollapsibleContext"]);
const TRIGGER_SPREADS = new Set(["triggerProps", "triggerControlProps"]);

function isJsx(node: TSESTree.Node): boolean {
  return node.type === "JSXElement" || node.type === "JSXFragment";
}

/** The expression renders markup: JSX, or a list of it (`xs.map((x) => <X/>)`). */
function yieldsJsx(node: TSESTree.Node): boolean {
  if (isJsx(node)) return true;
  if (
    node.type !== "CallExpression" ||
    node.callee.type !== "MemberExpression" ||
    node.callee.property.type !== "Identifier" ||
    (node.callee.property.name !== "map" &&
      node.callee.property.name !== "flatMap")
  ) {
    return false;
  }
  const fn = node.arguments[0];
  if (
    !fn ||
    (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")
  ) {
    return false;
  }
  if (fn.body.type !== "BlockStatement") return isJsx(fn.body);
  return fn.body.body.some(
    (st) =>
      st.type === "ReturnStatement" &&
      st.argument != null &&
      isJsx(st.argument),
  );
}

function calleeName(
  node: TSESTree.Expression | null | undefined,
): string | null {
  if (!node || node.type !== "CallExpression") return null;
  const c = node.callee;
  if (c.type === "Identifier") return c.name;
  return null;
}

function attr(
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

function elementName(el: TSESTree.JSXOpeningElement): string | null {
  if (el.name.type === "JSXIdentifier") return el.name.name;
  if (el.name.type === "JSXMemberExpression") return el.name.property.name;
  return null;
}

/** The element is a disclosure trigger: its children are the trigger's own
 *  chrome, never the content it discloses. */
function isTriggerElement(el: TSESTree.JSXOpeningElement): boolean {
  if (attr(el, "aria-expanded")) return true;
  if (elementName(el) === "CollapsibleTrigger") return true;
  return el.attributes.some((a) => {
    if (a.type !== "JSXSpreadAttribute") return false;
    const arg = a.argument;
    if (arg.type === "Identifier") return TRIGGER_SPREADS.has(arg.name);
    return (
      arg.type === "MemberExpression" &&
      arg.property.type === "Identifier" &&
      TRIGGER_SPREADS.has(arg.property.name)
    );
  });
}

function insideTrigger(node: TSESTree.Node): boolean {
  for (let n: TSESTree.Node | undefined = node.parent; n; n = n.parent) {
    if (n.type === "JSXElement" && isTriggerElement(n.openingElement)) {
      return true;
    }
  }
  return false;
}

/** Strip `!`, parentheses-free by AST, and TS non-null wrappers. */
function unwrap(node: TSESTree.Node): TSESTree.Node {
  let n = node;
  for (;;) {
    if (n.type === "UnaryExpression" && n.operator === "!") n = n.argument;
    else if (n.type === "TSNonNullExpression") n = n.expression;
    else if (n.type === "ChainExpression") n = n.expression;
    else return n;
  }
}

function isEmptyBranch(node: TSESTree.Node): boolean {
  return (
    (node.type === "Literal" &&
      (node.value === null || node.value === false || node.value === "")) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}

export default createRule<[], MessageIds>({
  name: "no-unanimated-disclosure",
  meta: {
    type: "problem",
    docs: {
      description:
        "Disclosure content gated on an open/expanded boolean must fold through FoldMotion / CollapsibleContent, never mount and unmount in one frame.",
    },
    schema: [],
    messages: {
      unanimatedDisclosure:
        "`{{test}}` gates disclosure content with no fold motion — it mounts and unmounts in one frame. " +
        "Render the content through the collapsible primitive instead: `<FoldMotion {...contentProps}>` " +
        "(contentProps from useCollapsible), `<CollapsibleContent>` under a <Collapsible>, or " +
        "`<FoldMotion open={…}>` when the open state lives elsewhere (padding and borders go on a box INSIDE it). " +
        "See plugins/primitives/plugins/collapsible/CLAUDE.md.",
    },
  },
  defaultOptions: [],
  create(context) {
    const sourceCode = context.sourceCode;
    /** Variables holding a disclosure boolean. */
    const openVars = new Set<TSESLint.Scope.Variable>();
    /** Variables holding a useCollapsible / useCollapsibleContext result. */
    const collapsibleObjs = new Set<TSESLint.Scope.Variable>();
    /** Variables holding useExpandAll's `expanded` set. */
    const expandedSets = new Set<TSESLint.Scope.Variable>();
    /** Variables holding a whole useExpandAll result. */
    const expandAllObjs = new Set<TSESLint.Scope.Variable>();
    const candidates: { node: TSESTree.Node; test: TSESTree.Node }[] = [];

    function declared(id: TSESTree.Identifier): TSESLint.Scope.Variable | null {
      return (
        sourceCode
          .getDeclaredVariables(id.parent as TSESTree.Node)
          .find((v) => v.name === id.name) ?? null
      );
    }

    function resolve(id: TSESTree.Identifier): TSESLint.Scope.Variable | null {
      let scope: TSESLint.Scope.Scope | null = sourceCode.getScope(id);
      while (scope) {
        const ref = scope.references.find((r) => r.identifier === id);
        if (ref) return ref.resolved;
        const v = scope.set.get(id.name);
        if (v) return v;
        scope = scope.upper;
      }
      return null;
    }

    /** The variables a destructured property's value pattern binds. */
    function variablesOfPattern(
      decl: TSESTree.VariableDeclarator,
      pattern: TSESTree.Node,
    ): TSESLint.Scope.Variable[] {
      const target =
        pattern.type === "AssignmentPattern" ? pattern.left : pattern;
      if (target.type !== "Identifier") return [];
      return sourceCode
        .getDeclaredVariables(decl)
        .filter((v) => v.name === target.name);
    }

    /** `const { open, expanded } = useX()` / `const c = useX()`. */
    function recordHookBinding(node: TSESTree.VariableDeclarator) {
      const hook = calleeName(node.init);
      if (!hook) return;
      const isCollapsible = HOOKS_WITH_OPEN.has(hook);
      const isExpandAll = hook === "useExpandAll";
      if (!isCollapsible && !isExpandAll) return;
      if (node.id.type === "Identifier") {
        const v = declared(node.id);
        if (v) (isCollapsible ? collapsibleObjs : expandAllObjs).add(v);
        return;
      }
      if (node.id.type !== "ObjectPattern") return;
      for (const p of node.id.properties) {
        if (p.type !== "Property" || p.key.type !== "Identifier") continue;
        if (isCollapsible && p.key.name === "open") {
          for (const v of variablesOfPattern(node, p.value)) openVars.add(v);
        }
        if (isExpandAll && p.key.name === "expanded") {
          for (const v of variablesOfPattern(node, p.value))
            expandedSets.add(v);
        }
      }
    }

    /** The disclosure read in `test`, as written — or null if it reads none. */
    function disclosureRead(test: TSESTree.Node): TSESTree.Node | null {
      const n = unwrap(test);
      if (n.type === "LogicalExpression") {
        return disclosureRead(n.left) ?? disclosureRead(n.right);
      }
      if (n.type === "Identifier") {
        const v = resolve(n);
        return v && openVars.has(v) ? n : null;
      }
      if (n.type === "MemberExpression") {
        if (
          n.property.type === "Identifier" &&
          n.property.name === "open" &&
          n.object.type === "Identifier"
        ) {
          const v = resolve(n.object);
          if (v && collapsibleObjs.has(v)) return n;
        }
        return null;
      }
      if (
        n.type === "CallExpression" &&
        n.callee.type === "MemberExpression" &&
        n.callee.property.type === "Identifier" &&
        n.callee.property.name === "has"
      ) {
        const obj = n.callee.object;
        if (obj.type === "Identifier") {
          const v = resolve(obj);
          if (v && expandedSets.has(v)) return n;
        }
        if (
          obj.type === "MemberExpression" &&
          obj.property.type === "Identifier" &&
          obj.property.name === "expanded" &&
          obj.object.type === "Identifier"
        ) {
          const v = resolve(obj.object);
          if (v && expandAllObjs.has(v)) return n;
        }
      }
      return null;
    }

    return {
      VariableDeclarator: recordHookBinding,
      LogicalExpression(node) {
        // The outermost `&&` of a chain only: `a && open && <X/>` once.
        if (node.operator !== "&&" || !yieldsJsx(node.right)) return;
        candidates.push({ node, test: node.left });
      },
      ConditionalExpression(node) {
        const markup = yieldsJsx(node.consequent)
          ? node.alternate
          : yieldsJsx(node.alternate)
            ? node.consequent
            : null;
        if (!markup || (!yieldsJsx(markup) && !isEmptyBranch(markup))) return;
        candidates.push({ node, test: node.test });
      },
      // A hook binding may be declared after a render callback that reads it,
      // so the candidates are judged once every binding is recorded.
      "Program:exit"() {
        for (const { node, test } of candidates) {
          if (insideTrigger(node)) continue;
          const read = disclosureRead(test);
          if (!read) continue;
          context.report({
            node,
            messageId: "unanimatedDisclosure",
            data: { test: sourceCode.getText(read) },
          });
        }
      },
    };
  },
});

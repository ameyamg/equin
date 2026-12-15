import { lintRuleCreator } from "@plugins/framework/plugins/tooling/plugins/lint/core";

/**
 * no-view-activation-props
 *
 * A DataView view child (`plugins/primitives/plugins/data-view/plugins/<view>/web/`)
 * never spreads a row's activation onto an element itself:
 *
 *   import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
 *   <div {...activationProps(act)} tabIndex={0} onKeyDown={…} />   // <-- flagged import
 *
 * An item that activates is a stop of the DataView's focus group: its
 * element takes the stop's props (roving tabIndex, the arrows, Enter /
 * Space) and the link gestures together, from ONE hook —
 * `useDataViewRowStop(key, activation)` (data-view web). A view spreading
 * `activationProps` (or `activationKeyDown`) itself draws a focusable item
 * the arrow keys never reach.
 *
 * Compensates for: a view is handed the raw `Activation` per row
 * (`DataViewRenderProps.rowActivation`) and draws its own element, so it can
 * still spread it without the stop (task-1797340688-hcbqmq moves the last
 * views — gallery, masonry, icons — onto the hook; a view receiving its
 * item's props instead of an `Activation` would make this unspellable).
 * `runActivation` stays allowed: j / k and a tree row's `onSelect` run an
 * activation without drawing an element.
 */

const createRule = lintRuleCreator(import.meta.url);

/** Where the view children live: `<VIEWS><view>/web/…`. */
const VIEWS = "plugins/primitives/plugins/data-view/plugins/";

function isViewWebFile(filename: string): boolean {
  const at = filename.indexOf(VIEWS);
  if (at === -1) return false;
  const rest = filename.slice(at + VIEWS.length).split("/");
  return rest.length > 2 && rest[1] === "web";
}
const LINK_GESTURE_WEB = "@plugins/primitives/plugins/link-gesture/web";
const BANNED = new Set(["activationProps", "activationKeyDown"]);

export default createRule({
  name: "no-view-activation-props",
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow a DataView view spreading a row's activation itself — an item that " +
        "activates takes its props from `useDataViewRowStop`, which makes it a focus stop.",
    },
    schema: [],
    messages: {
      viewActivationProps:
        "`{{name}}` in a DataView view draws a focusable item the arrow keys never reach. " +
        "Spread `useDataViewRowStop(key, activation)` (@plugins/primitives/plugins/data-view/web) " +
        "instead: the focus stop's props and the link gestures in one. See " +
        "plugins/primitives/plugins/data-view/CLAUDE.md (Row activation is PER ROW).",
    },
  },
  defaultOptions: [],
  create(context) {
    if (!isViewWebFile(context.filename)) return {};
    return {
      ImportDeclaration(node) {
        if (node.source.value !== LINK_GESTURE_WEB) return;
        for (const spec of node.specifiers) {
          if (spec.type !== "ImportSpecifier") continue;
          const name =
            spec.imported.type === "Identifier"
              ? spec.imported.name
              : spec.imported.value;
          if (!BANNED.has(name)) continue;
          context.report({
            node: spec,
            messageId: "viewActivationProps",
            data: { name },
          });
        }
      },
    };
  },
});

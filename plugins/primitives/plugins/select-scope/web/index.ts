import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { defineShortcut } from "@plugins/primitives/plugins/shortcuts/web";
import { scopeAt, selectAllIn } from "./internal/select-scope";

export {
  ContentScope,
  SELECT_SCOPE_ATTR,
  selectScopeProps,
} from "./internal/select-scope";

export default {
  description:
    "Scoped Ctrl+A (Select All) for content containers. Wrap content in <ContentScope>, or spread selectScopeProps (a data-select-scope mark, never a tabIndex) onto any root to make it the scope: the page's one Ctrl/Cmd+A shortcut selects only the innermost scope around where the user is — the focused element, or the element last pressed when the focus is on the body — so a scope never holds the focus.",
  contributions: [
    defineShortcut({
      id: "select-scope.select-all",
      keys: "mod+a",
      label: "Select all in this box",
      when: (event, place) => scopeAt(event, place) !== null,
      handler: (key) => {
        // A keystroke only: it has no group, so no command list runs it.
        if (key === undefined)
          throw new Error("select-scope: select all runs on a keystroke only");
        const scope = scopeAt(key.event, key.place);
        if (scope !== null) selectAllIn(scope);
      },
    }),
  ],
} satisfies PluginDefinition;

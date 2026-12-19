import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  TopSearch,
  TopSearchEmpty,
  type TopSearchProps,
} from "./components/top-search";
export { Highlight } from "./components/highlight";
export type {
  TopSearchItem,
  TopSearchSection,
  TopSearchResults,
  TopSearchFound,
} from "./internal/types";

export default {
  description:
    "An app's one search for the app shell's top strip (AppShellLayout searchSlot): TopSearch — the pill field (`/` to focus, ↑↓ ↵ Esc) and the results panel under it (sections with a heading and count, rows with a lead, a marked title, a meta line, and the actions and ↵ hint of the active row, a scope row, loading and a TopSearchEmpty state) — and Highlight (the query's words marked in a text). Its look is the ui/tokens/top-search group's.",
  contributions: [],
} satisfies PluginDefinition;

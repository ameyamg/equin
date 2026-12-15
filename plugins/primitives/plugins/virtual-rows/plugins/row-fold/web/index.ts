import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { useRowFold } from "./internal/use-row-fold";
export type {
  RowFold,
  RowFoldChromeProps,
  RowFoldHostProps,
  RowFoldProps,
  RowFoldTriggerProps,
  RowFoldWithDisclosures,
  UseRowFoldOptions,
} from "./internal/use-row-fold";
export { RowFoldColumn } from "./internal/row-fold-column";
export type {
  RowFoldColumnProps,
  RowFoldColumnRow,
  RowFoldColumnRowBase,
  RowFoldColumnRowWithDisclosures,
} from "./internal/row-fold-column";

export default {
  description:
    "Disclosure motion for flat lists: useRowFold — given the rows and the open keys they were flattened under, rows a disclosure reveals grow in, rows it hides fold out (kept drawn until gone) and the rows below slide; given a query (what the rows are a window of), rows that only leave the list fold out too; any other change (scroll, search, live inserts, paging) lands as is. Owned by the flat renderers (VirtualRows, DataTable). Core: the pure disclosure diff; the fold timing is collapsible's (foldTiming), one clock for every fold. RowFoldColumn draws a plain column that folds (host, row boxes, the rows folding away) and hands each row its disclosures' triggers (useRowFold().disclosure: aria-expanded read from openKeys — the only flat-list trigger); a fold read with no host or no marked rows throws.",
  contributions: [],
} satisfies PluginDefinition;

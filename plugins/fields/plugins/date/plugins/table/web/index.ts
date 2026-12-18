import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { DataViewSlots } from "@plugins/primitives/plugins/data-view/web";
import { DATE_CELL_DISPLAYS, DateCell } from "./components/date-cell";

export default {
  description:
    'Date field type: data-view table cell (read-only): a relative time by default, or — a field\'s `display` — the month and year (`month-year`: "Oct 2025") or the date (`date`).',
  contributions: [
    DataViewSlots.Cell({
      match: "date",
      companion: true,
      displays: DATE_CELL_DISPLAYS,
      component: DateCell,
    }),
  ],
} satisfies PluginDefinition;

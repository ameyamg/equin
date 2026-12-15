import { defineRenderSlot } from "@plugins/primitives/plugins/slot-render/web";
import { defineSlot } from "@plugins/framework/plugins/web-sdk/core";
import type { HealthCause, HealthReportRow } from "../core";

/**
 * The health report's one extension point.
 *
 * A render slot: the rows are drawn, so their order is the slot's reorder
 * layout (`config/shell/health-report/shell.health-report.row.jsonc`), never a
 * number on the row. The report reads it as a tree with `useSlotLayout` (an
 * `overflow` node's rows behind its chevron) and draws the rows
 * itself — info rows first, the quiet ones folded into one card — each inside
 * the slot's item middlewares (`renderAsContribution`), so a crash or an
 * element pick on a row names its contributor.
 *
 * ```ts
 * HealthReport.Row({
 *   kind: "status",
 *   id: "connection",
 *   title: "Connection",
 *   useStatus: useConnectionHealth,
 * })
 * ```
 */
export const HealthReport = {
  Row: defineRenderSlot<HealthReportRow>({
    docLabel: (row) => (row.kind === "info" ? row.id : row.title),
  }),
  /**
   * Something outside every row that makes rows fail (the machine offline),
   * with its recent outages. A row names it in its failure's `causedBy`; a
   * failure inside one of its outages is folded under it (`mergeDot`). A data
   * slot: the report draws each active cause itself, first, in contribution
   * order.
   *
   * ```ts
   * HealthReport.Cause({
   *   id: "internet",
   *   label: "Offline",
   *   icon: symbol("wifi-off"),
   *   useOutages: useInternetOutages, // () => HealthOutages
   * })
   * ```
   */
  Cause: defineSlot<HealthCause>({ docLabel: (cause) => cause.id }),
};

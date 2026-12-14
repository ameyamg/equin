import { defineTokenGroup } from "@plugins/ui/plugins/theme-engine/core";

/**
 * The colours charts draw data in.
 *
 * - `chart-1` … `chart-5`: the series ramp — several series side by side
 *   (stacked areas, a comparison's lines), one step each.
 * - `chartHue`: the ONE hue of a chart that has one — a heatmap's cells (the
 *   hue mixed into the empty cell's surface, darker for more), a single
 *   series' line or bars. It follows the accent (`--primary-text`, as a
 *   `Meter`'s fill does), so a theme that re-colours its accent re-colours
 *   its one-hue charts with it; a theme that wants them apart sets it.
 */
export const chartGroup = defineTokenGroup("chart", {
  "chart-1": { default: "oklch(0.81 0.10 252)", label: "Chart 1" },
  "chart-2": { default: "oklch(0.62 0.19 260)", label: "Chart 2" },
  "chart-3": { default: "oklch(0.55 0.22 263)", label: "Chart 3" },
  "chart-4": { default: "oklch(0.49 0.22 264)", label: "Chart 4" },
  "chart-5": { default: "oklch(0.42 0.18 266)", label: "Chart 5" },
  chartHue: { default: "var(--primary-text)", label: "One-hue chart" },
});

export type ChartTokenValues = {
  [K in keyof typeof chartGroup.schema]: string;
};

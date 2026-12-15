import { defineTokenGroup } from "@plugins/ui/plugins/theme-engine/core";

/**
 * The colours charts draw data in.
 *
 * - `chart-1` … `chart-5`: the series ramp — several series side by side
 *   (stacked areas, a comparison's lines), one step each.
 * - `chart-1` is also the colour of every chart that draws ONE series (a
 *   single line or bars, a heatmap's cells, a sparkline's dot), so every
 *   chart of a scope agrees. It never follows the accent: an app that wants
 *   its charts in another colour sets this palette in its theme.
 */
export const chartGroup = defineTokenGroup("chart", {
  // Every one-series chart's colour: dark enough to read as a line on the
  // light card (3.9:1), its light tint on the dark card (10:1).
  "chart-1": {
    default: "oklch(0.60 0.13 252)",
    darkDefault: "oklch(0.81 0.10 252)",
    label: "Chart 1",
  },
  "chart-2": { default: "oklch(0.62 0.19 260)", label: "Chart 2" },
  "chart-3": { default: "oklch(0.55 0.22 263)", label: "Chart 3" },
  "chart-4": { default: "oklch(0.49 0.22 264)", label: "Chart 4" },
  "chart-5": { default: "oklch(0.42 0.18 266)", label: "Chart 5" },
});

export type ChartTokenValues = {
  [K in keyof typeof chartGroup.schema]: string;
};

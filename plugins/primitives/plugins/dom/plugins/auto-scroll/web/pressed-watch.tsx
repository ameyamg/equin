import { useEffect } from "react";
import { defineReportSink } from "@plugins/primitives/plugins/report-sink/core";
import {
  installPressedWatch,
  type PressedMovedFault,
} from "./internal/pressed-watch";

/**
 * Where a press whose element moved goes: `reports/scroll-anchor-moved`
 * drains it into a report. auto-scroll never imports `reports`.
 */
export const pressedMovedSink = defineReportSink<PressedMovedFault>(
  "primitives/plugins/dom/plugins/auto-scroll:pressedMovedSink",
);

/**
 * The always-on detector of "what the reader acted on did not stay where
 * they acted on it": every press in a `[data-scroller]` is watched until the
 * motion it started settles (see `installPressedWatch`). Mounted once at
 * `Core.Root`; renders nothing.
 */
export function PressedWatch(): null {
  useEffect(() => installPressedWatch((f) => pressedMovedSink.emit(f)), []);
  return null;
}

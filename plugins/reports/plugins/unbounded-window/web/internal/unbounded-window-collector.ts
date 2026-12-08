import type { UnboundedWindowFault } from "@plugins/primitives/plugins/virtual-rows/web";
import { report } from "@plugins/reports/web";
import type { UnboundedWindowPayload } from "@plugins/reports/plugins/unbounded-window/core";

// The handler of virtual-rows' `unboundedWindowReportSink`, drained through a
// `ReportSinks.Collector` keyed by `primitives.virtual-rows` (so it ships only
// where the primitive does). The primitive must not import `reports`; this
// owns the mapping from its neutral fault to a `kind: "unbounded-window"`
// report — the same inversion panel-overflow uses.
export function collectUnboundedWindow(d: UnboundedWindowFault): void {
  // `satisfies` pins the primitive's fault to this plugin's core schema,
  // which cannot import a web-runtime type.
  const data = {
    origin: d.origin,
    originPath: d.originPath,
    region: d.region,
    scroller: d.scroller,
    rows: d.rows,
    items: d.items,
    extent: d.extent,
    viewportHeight: d.viewportHeight,
    screenHeight: d.screenHeight,
    message: d.message,
  } satisfies UnboundedWindowPayload;
  void report({
    kind: "unbounded-window",
    source: "client-unbounded-window",
    message: `Unbounded window (${d.region ?? d.origin ?? d.scroller}): ${d.message}`,
    url: window.location.href,
    userAgent: navigator.userAgent,
    data,
  });
}

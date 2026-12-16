import type { ReactElement, ReactNode } from "react";

/**
 * A message standing in for an op Gantt — its loading, failed, unavailable or
 * empty state. The Gantt is full-bleed (its rule strips span its box) and pads
 * its own rows (`px-lg`), so nothing around it pays an inset: the message
 * pads to the Gantt's own text edge, the same wherever the Gantt sits (a
 * bordered card, a profiling section, a pane body). A `Placeholder` / `Loading`
 * inside lands there by doing nothing. A local part (this plugin's
 * `exempt/index.ts`).
 */
export function GanttMessage({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return <div className="px-lg">{children}</div>;
}

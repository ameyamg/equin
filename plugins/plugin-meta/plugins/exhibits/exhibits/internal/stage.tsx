import type { ReactNode } from "react";

/**
 * What a `PaneChrome` root gives a pane's body: a bounded height and the pane
 * edge published as `--pane-inset`. `data-stage` names the box for the e2e
 * script that measures it.
 */
export function PaneStage({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <div
      data-stage={name}
      className="h-[260px] bg-background [--pane-inset:var(--document-pad-x)] part-owed-floor"
    >
      {children}
    </div>
  );
}

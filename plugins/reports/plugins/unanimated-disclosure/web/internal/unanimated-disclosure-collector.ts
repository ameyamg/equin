import type { UnanimatedDisclosureFault } from "@plugins/primitives/plugins/collapsible/web";
import { collectMeta } from "@plugins/primitives/plugins/ui-context/web";
import { report } from "@plugins/reports/web";
import type { UnanimatedDisclosurePayload } from "@plugins/reports/plugins/unanimated-disclosure/core";

// The handler of collapsible's `unanimatedDisclosureSink`, drained through a
// `ReportSinks.Collector` keyed by `primitives.collapsible` (so it ships only
// where the collapsible does). The collapsible must not import `reports` (nor
// ui-context), so its fold check emits the trigger ELEMENT into a
// module-level sink; this reads it — while it is still the live node — into a
// `kind: "unanimated-disclosure"` report. The same inversion
// popover-anchor-lost uses.
export function collectUnanimatedDisclosure(
  d: UnanimatedDisclosureFault,
): void {
  const trigger =
    d.trigger === null
      ? null
      : (() => {
          const meta = collectMeta(d.trigger);
          return {
            element: meta.element,
            path: meta.path,
            source: meta.source,
            owner: meta.owner,
            selector: meta.selector,
          };
        })();
  const who = trigger?.element ?? "A trigger no element names";
  const message =
    d.cause === "no-fold"
      ? `${who} opened, and no FoldMotion was rendered for its content.`
      : `${who} opened, and its FoldMotion mounted already open — it is gated on open above it.`;
  const data = {
    cause: d.cause,
    trigger,
    message,
  } satisfies UnanimatedDisclosurePayload;
  void report({
    kind: "unanimated-disclosure",
    source: "client-unanimated-disclosure",
    message: `Unanimated disclosure: ${message}`,
    url: window.location.href,
    userAgent: navigator.userAgent,
    data,
  });
}

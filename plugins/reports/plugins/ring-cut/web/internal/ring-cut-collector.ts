import { collectMeta } from "@plugins/primitives/plugins/ui-context/web";
import { report } from "@plugins/reports/web";
import {
  ringCutFingerprint,
  type RingCutPayload,
} from "@plugins/reports/plugins/ring-cut/core";
import type { RingFault } from "./ring-fault";

function info(el: Element): RingCutPayload["element"] {
  const meta = collectMeta(el);
  return {
    element: meta.element,
    path: meta.path,
    source: meta.source,
    owner: meta.owner,
    selector: meta.selector,
  };
}

// A component's ring is one defect however many of its rows show it: this
// page files each fingerprint once (the engine dedupes across pages).
const filed = new Set<string>();

/** Files one ring fault the page watch confirmed as a `ring-cut` report. */
export function reportRingCut(fault: RingFault): void {
  const element = info(fault.element);
  const by = fault.by === null ? null : info(fault.by);
  const where = fault.sides.join(", ");
  const message =
    fault.cause === "clipped"
      ? `${element.element}'s ring is cut on its ${where} by ${by?.element ?? "the window's edge"}.`
      : `${element.element}'s ring is covered on its ${where} by ${by?.element ?? "another box"}.`;
  const data = {
    cause: fault.cause,
    element,
    ring: fault.ring.text,
    sides: fault.sides,
    by,
    message,
  } satisfies RingCutPayload;
  const key = ringCutFingerprint(data);
  if (filed.has(key)) return;
  filed.add(key);
  void report({
    kind: "ring-cut",
    source: "client-ring-cut",
    message: `Ring ${fault.cause === "clipped" ? "cut" : "covered"}: ${message}`,
    url: window.location.href,
    userAgent: navigator.userAgent,
    data,
  });
}

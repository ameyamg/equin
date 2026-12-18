import { useEffect } from "react";
import { installRingWatch } from "../internal/ring-watch";
import { reportRingCut } from "../internal/ring-cut-collector";

/** Invisible global controller (Core.Root): installs the page's ring watch once. */
export function RingCutController(): null {
  useEffect(() => installRingWatch(reportRingCut).dispose, []);
  return null;
}

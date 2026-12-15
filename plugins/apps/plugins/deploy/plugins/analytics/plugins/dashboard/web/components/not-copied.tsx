import type { ReactNode } from "react";
import { ANALYTICS_MIRROR_SET_ID } from "@plugins/apps/plugins/deploy/plugins/analytics/plugins/collect/core";
import { useMirrorCopy } from "@plugins/apps/plugins/deploy/plugins/site-mirror/plugins/pull/web";

/**
 * Whether the analytics copy a `not-copied` answer waits on is COMING: a pull
 * is asked for (or the copy's status is not read yet, or the copy just landed
 * and the answer has not caught up). `false`: no copy is coming — the first
 * pull failed, or none ran — so a reader draws no loader (it would never
 * end: on an agent worktree the pull always fails) and leaves the why to
 * `MirrorFreshness`.
 */
export function useAnalyticsCopyComing(deploymentId: string): boolean {
  const copy = useMirrorCopy(deploymentId, ANALYTICS_MIRROR_SET_ID);
  switch (copy.kind) {
    case "loading":
    case "copied":
      return true;
    case "error":
      // MirrorFreshness, beside every reader, shows the status read's error.
      return false;
    case "not-copied":
      return copy.syncing;
  }
}

/** A `not-copied` answer: `loader` while a copy is coming, else nothing. */
export function NotCopied({
  deploymentId,
  loader,
}: {
  deploymentId: string;
  loader: ReactNode;
}): ReactNode {
  return useAnalyticsCopyComing(deploymentId) ? loader : null;
}

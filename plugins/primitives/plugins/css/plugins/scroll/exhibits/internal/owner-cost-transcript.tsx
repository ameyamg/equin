import type { ReactNode } from "react";
import { FollowerStream } from "./follower";

/**
 * What the scroll owner costs on a transcript-sized follower: 1500 rows of
 * history in one column (as a conversation's transcript draws them), a step
 * streamed every animation frame, followed at the end. Measured by
 * `dom/auto-scroll/e2e/owner-profile.ts --path …/scroll/owner-cost-transcript`.
 */
export default function OwnerCostTranscript(): ReactNode {
  return <FollowerStream pace="frames" initialRows={1500} maxRows={2500} />;
}

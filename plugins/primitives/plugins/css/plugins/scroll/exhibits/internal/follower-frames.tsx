import type { ReactNode } from "react";
import { FollowerStream } from "./follower";

/** The follower exhibit streaming a step every animation frame. */
export default function FollowerFramesExhibit(): ReactNode {
  return <FollowerStream pace="frames" />;
}

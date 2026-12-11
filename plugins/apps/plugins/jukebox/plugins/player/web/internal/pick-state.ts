import { useSyncExternalStore } from "react";
import type {
  YouTubePlayerController,
  YouTubePlayerState,
} from "@plugins/integrations/plugins/youtube/web";

const LOADING: YouTubePlayerState = { kind: "loading" };
const noSubscribe = () => () => {};
const loading = () => LOADING;

/** The mounted player's state, or `loading` while no player is mounted. */
export function usePlayerState(
  controller: YouTubePlayerController | null,
): YouTubePlayerState {
  return useSyncExternalStore(
    controller?.subscribe.bind(controller) ?? noSubscribe,
    controller?.getSnapshot.bind(controller) ?? loading,
    controller?.getSnapshot.bind(controller) ?? loading,
  );
}

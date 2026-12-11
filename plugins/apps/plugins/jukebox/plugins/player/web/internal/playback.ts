import { useConfig } from "@plugins/config_v2/web";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { useLive } from "@plugins/network/plugins/live/web";
import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useAwaitResourceWrite } from "@plugins/network/plugins/live/plugins/optimistic-mutation/web";
import {
  jukeboxPlayback,
  jukeboxPlayerOp,
  jukeboxQueueOp,
  type Playback,
  type PlayerOp,
  type QueueOp,
  type QueueOutcome,
} from "../../core";
import { jukeboxPlayerConfig } from "../../shared/config";
import { PAGE_ID } from "./page";

/** The shared playback — the queue around its song, and the page playing it — live. */
export function usePlayback(): ResourceResult<Playback> {
  return useLive(jukeboxPlayback);
}

export interface PlaybackWrites {
  /**
   * Move the shared queue; resolves once this page's read of the playback
   * holds the move (so a caller starting sound plays the new song, never a
   * blip of the old one).
   */
  queue(op: QueueOp): Promise<QueueOutcome>;
  /** Say something about the playing page; resolves once it is read back. */
  player(op: PlayerOp): Promise<void>;
}

/** The shared playback's writes, from this page. */
export function usePlaybackWrites(): PlaybackWrites {
  const { autoplay } = useConfig(jukeboxPlayerConfig);
  const queueOp = useEndpointMutation(jukeboxQueueOp);
  const playerOp = useEndpointMutation(jukeboxPlayerOp);
  const awaitWrite = useAwaitResourceWrite();
  const landed = async (watermark: string | null) => {
    if (watermark !== null) await awaitWrite(jukeboxPlayback, watermark);
  };
  return {
    queue: async (op) => {
      const r = await queueOp.mutateAsync({
        body: { pageId: PAGE_ID, autoplay, op },
      });
      await landed(r.watermark);
      return r.outcome;
    },
    player: async (op) => {
      const r = await playerOp.mutateAsync({ body: { pageId: PAGE_ID, op } });
      await landed(r.watermark);
    },
  };
}

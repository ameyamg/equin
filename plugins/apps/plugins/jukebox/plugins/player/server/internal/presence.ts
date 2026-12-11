import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import { _jukeboxPlayback } from "./tables";

// The playing page's presence: `jukebox.page-presence`, its subscription's end
// the signal. The live runtime keeps a closed socket's subscriptions for its
// reconnect linger (`SOCKET_LINGER_MS`), so a reconnect after a network blip
// replays the tuple and `whileSubscribed` never stops: no flicker, and no
// timer here. A page gone for good (crashed, offline, asleep) stops it once
// the linger passes.

export interface PagePresenceDeps {
  /** Whether page `pageId` is the active page (reads jukebox_playback). */
  holdsPlace(pageId: string): Promise<boolean>;
  /** Page `pageId`'s presence ended: mark it paused if it still plays. */
  gone(pageId: string): Promise<unknown>;
}

/**
 * The serve options of `jukebox.page-presence`. Shared by the server and the
 * presence test, which serves it on a bare runtime with its own deps.
 */
export function pagePresenceOptions(deps: PagePresenceDeps) {
  return {
    source: "db",
    reads: {
      tables: [_jukeboxPlayback],
      reason: "whether the page is the active one is the playback row's",
    },
    loader: async ({ pageId }: { pageId: string }) => ({
      holdsPlace: await deps.holdsPlace(pageId),
    }),
    whileSubscribed:
      ({ pageId }: { pageId: string }) =>
      () =>
        void runTracked("jukebox:page-gone", () => deps.gone(pageId)),
  } as const;
}

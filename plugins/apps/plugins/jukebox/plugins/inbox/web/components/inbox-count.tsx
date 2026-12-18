import { useLive } from "@plugins/network/plugins/live/web";
import {
  mapResource,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import type { Counts } from "@plugins/primitives/plugins/app-shell/plugins/nav-count/core";
import { jukeboxSongs } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";

/**
 * The sidebar entry's count: how many songs wait in the inbox to be filed
 * (nothing at zero) — an `attention` count, which a theme may highlight.
 */
export function useInboxCount(): ResourceResult<Counts> {
  const count = useLive(jukeboxSongs, { count: true, where: { inbox: true } });
  return mapResource<number, Counts>(count, (n) =>
    n === 0
      ? []
      : {
          n,
          tone: "attention",
          label: `${n.toLocaleString()} song${n === 1 ? "" : "s"} to file`,
        },
  );
}

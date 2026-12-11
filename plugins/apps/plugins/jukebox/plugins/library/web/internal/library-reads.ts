import { useLive } from "@plugins/network/plugins/live/web";
import { useCombinedResources } from "@plugins/network/plugins/live/plugins/live-state/web";
import { jukeboxLibraryShape } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import {
  useJukeboxArtists,
  useJukeboxTags,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/web";

/**
 * What the sidebar and every scope's view read before they can draw: the
 * tags, the artists and the library's shape (counts, covers, placement) —
 * one result, ready once all three are.
 */
export function useLibraryReads() {
  const tags = useJukeboxTags();
  const artists = useJukeboxArtists();
  const shape = useLive(jukeboxLibraryShape);
  return useCombinedResources({ tags, artists, shape });
}

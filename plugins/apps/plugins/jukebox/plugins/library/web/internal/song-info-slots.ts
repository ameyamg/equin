import type { ComponentType } from "react";
import { defineRenderSlot } from "@plugins/primitives/plugins/slot-render/web";
import type { JukeboxSong } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";

/**
 * The song info card's extension points.
 *
 * `DeadActions`: what the card offers on a song whose video is dead — drawn
 * at the end of its "Removed from YouTube" notice (find-video's Find a new
 * video).
 */
export const SongInfo = {
  DeadActions: defineRenderSlot<{
    component: ComponentType<{ song: JukeboxSong }>;
  }>(),
};

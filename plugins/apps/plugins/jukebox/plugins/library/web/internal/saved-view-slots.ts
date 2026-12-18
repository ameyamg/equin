import type { ComponentType } from "react";
import { defineRenderSlot } from "@plugins/primitives/plugins/slot-render/web";
import type {
  SavedView,
  SongsWhere,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";

/** What a saved view's header hands each of its contributed actions. */
export interface SavedViewActionProps {
  readonly view: SavedView;
  /** The songs it holds, as the songs window's filter (`savedViewFilter`). */
  readonly where: SongsWhere;
  /** How many songs it holds; undefined while counted. */
  readonly songs: number | undefined;
}

/**
 * A saved view header's contributed actions, drawn after its own Play /
 * Shuffle (find-video's Find new videos, on a view of dead videos). Each
 * contributor decides from the view whether it applies.
 */
export const SavedViewActions = defineRenderSlot<{
  component: ComponentType<SavedViewActionProps>;
}>();

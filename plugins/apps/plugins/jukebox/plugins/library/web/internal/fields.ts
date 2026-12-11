import { useMemo } from "react";
import {
  FieldPresentation,
  type LiveFieldOptionsRead,
} from "@plugins/network/plugins/live/web";
import { mapResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { tagFieldOptions } from "@plugins/tag-tree/plugins/engine/core";
import { jukeboxSongsEntityRef } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { useJukeboxTags } from "@plugins/apps/plugins/jukebox/plugins/library-core/web";

/**
 * The tags field's options: the live tag tree, in tree order — each names
 * its parent, so a filter's nested operators reach a tag's descendants.
 * Loading until known, never an empty vocabulary.
 */
function useTagFieldOptions(): LiveFieldOptionsRead {
  const tags = useJukeboxTags();
  return useMemo(() => mapResource(tags, tagFieldOptions), [tags]);
}

/**
 * How the stored song fields present in every song list: the tags by name
 * (the tree's options); its video id — plumbing — and its original title
 * left out of the default columns.
 */
export const songPresentation = FieldPresentation.Register({
  owner: jukeboxSongsEntityRef,
  fields: {
    tags: { useOptions: useTagFieldOptions },
    youtubeId: { visible: false },
    // The song's free-form text (an imported bookmark's whole title): read
    // and edited on demand, not a default column beside the cleaned title.
    originalTitle: { visible: false },
  },
});

import { nullable } from "@plugins/fields/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { tagsField } from "@plugins/fields/plugins/tags/plugins/config/core";
import { rowKind, type RowKind } from "@plugins/network/plugins/live/core";

/**
 * A YouTube match as a row of the Find a new video dialog's list: a search
 * result, no database data, so a row kind (the list is a DataView over the
 * search's answer, held in memory).
 */
export const videoMatchRow = rowKind("jukebox.video-match", {
  fields: {
    title: textField({ label: "Title", primary: true }),
    channel: nullable(textField({ label: "Channel" })),
    viewCount: nullable(intField({ label: "Views" })),
    /**
     * Why it matches (Same title, Live, …), led by Best match on the first.
     * A tags field: chips, drawn on a line of their own.
     */
    labels: tagsField({ label: "Why" }),
    durationSec: nullable(intField({ label: "Length" })),
  },
  carry: {
    fields: {
      videoId: textField(),
      artistChannel: boolField(),
      /** The first match: the ranking's best. */
      best: boolField(),
    },
  },
  id: "videoId",
});

/** One row of the matches list. */
export type VideoMatchRow =
  typeof videoMatchRow extends RowKind<infer R> ? R : never;

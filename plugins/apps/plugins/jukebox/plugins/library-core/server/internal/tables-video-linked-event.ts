import { defineTriggerEvent } from "@plugins/infra/plugins/events/server";

/** A song now links to a YouTube video the library may not know the length of. */
export interface VideoLinkedPayload {
  [key: string]: unknown;
}

// Emitted in the transaction of every write that links a song to a video —
// an add, an import, a replaced video — so the length job (this plugin's
// machine half) reads the new video's length. No payload: the job reads every
// video still without one, so one run covers a whole import. No filter
// columns.
export const { event: jukeboxVideoLinked, table: _jukeboxVideoLinkedTriggers } =
  defineTriggerEvent<VideoLinkedPayload>({
    name: "jukebox.videoLinked",
    filters: {},
  });

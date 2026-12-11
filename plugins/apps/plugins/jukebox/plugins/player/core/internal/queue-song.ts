import type { JukeboxSong } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { isDeadVideo } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import type { QueueSong } from "./queue";

/**
 * A library song as the queue plays it — or why it cannot: it has no YouTube
 * video (`not-youtube`: open its link instead), or its video is dead.
 */
export type Playable =
  | { kind: "playable"; song: QueueSong }
  | { kind: "not-youtube"; url: string }
  | { kind: "dead" };

export function playableOf(
  song: Pick<
    JukeboxSong,
    "id" | "title" | "artist" | "youtubeId" | "url" | "videoStatus"
  >,
): Playable {
  if (song.youtubeId === null) return { kind: "not-youtube", url: song.url };
  if (isDeadVideo(song.videoStatus)) return { kind: "dead" };
  return {
    kind: "playable",
    song: {
      id: song.id,
      title: song.title,
      artist: song.artist,
      youtubeId: song.youtubeId,
    },
  };
}

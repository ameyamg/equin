import type { ReactNode } from "react";
import { ControlSizeProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import {
  defineItemActions,
  useDataViewActiveState,
  type ItemActionProps,
} from "@plugins/primitives/plugins/data-view/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { NewTabButton } from "@plugins/primitives/plugins/link-gesture/plugins/new-tab/web";
import { youtubeWatchUrl } from "@plugins/integrations/plugins/youtube/core";
import type { JukeboxSong } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import {
  playableOf,
  type QueueSong,
} from "@plugins/apps/plugins/jukebox/plugins/player/core";
import { useJukeboxPlayer } from "@plugins/apps/plugins/jukebox/plugins/player/web";
import { usePlayScope } from "./play";
import { playlistOrder, rowGroup, useSongScope } from "./song-scope";

const playIcon = symbol("play-arrow");
const equalizerIcon = symbol("graphic-eq");
const playNextIcon = symbol("playlist-play");
const queueIcon = symbol("playlist-add");
const artistIcon = symbol("person");

/** The song view's per-row action set, drawn by every view (list, gallery). */
export const SongActions = defineItemActions<JukeboxSong>();

/** The song the player is on: its Play rests (stays painted) while it is. */
export function useSongPlaying(song: JukeboxSong): boolean {
  return useJukeboxPlayer().nowPlayingSongId === song.id;
}

/** The queue's form of a playable row; null for a row the queue cannot play. */
function queueSong(row: JukeboxSong): QueueSong | null {
  const playable = playableOf(row);
  return playable.kind === "playable" ? playable.song : null;
}

/**
 * Play — the row's primary verb: the rest of its list plays from it (the
 * scope's playable songs in the view's order — its group's, while the view
 * groups — read from the server, never just the loaded page). A song with
 * no YouTube video opens its link; a dead one offers nothing.
 */
export function PlaySongAction({
  row,
  placement,
}: ItemActionProps<JukeboxSong>): ReactNode {
  const { scope, name } = useSongScope();
  const activeState = useDataViewActiveState();
  const play = usePlayScope();
  const playing = useSongPlaying(row);
  const playable = playableOf(row);
  if (playable.kind === "dead") return null;
  const primary = placement === "primary";
  const group = rowGroup(activeState, row);
  return (
    <ControlSizeProvider size={primary ? "lg" : "sm"}>
      <IconButton
        icon={playing ? equalizerIcon : playIcon}
        label={
          playable.kind === "not-youtube" ? `Open on ${row.source}` : "Play"
        }
        variant={primary ? "default" : "ghost"}
        className={primary ? "rounded-full shadow-cover" : undefined}
        onClick={(e) => {
          e.stopPropagation();
          if (playable.kind === "not-youtube") {
            window.open(playable.url, "_blank", "noopener");
            return;
          }
          const order = playlistOrder(activeState);
          return play({
            query: {
              scope,
              ...(group === undefined ? {} : { group }),
              ...(order === undefined ? {} : { order }),
            },
            name:
              group === undefined ||
              group.by === "addedAt" ||
              group.value === null
                ? name
                : `${name} · ${group.value}`,
            startSongId: row.id,
          });
        }}
      />
    </ControlSizeProvider>
  );
}

/** Play next: right after the song playing. */
export function PlayNextAction({ row }: ItemActionProps<JukeboxSong>) {
  const { playNext } = useJukeboxPlayer();
  const song = queueSong(row);
  if (song === null) return null;
  return (
    <IconButton
      icon={playNextIcon}
      label="Play next"
      onClick={(e) => {
        e.stopPropagation();
        playNext(song);
      }}
    />
  );
}

/** Add to queue: at its end. */
export function AddToQueueAction({ row }: ItemActionProps<JukeboxSong>) {
  const { addToQueue } = useJukeboxPlayer();
  const song = queueSong(row);
  if (song === null) return null;
  return (
    <IconButton
      icon={queueIcon}
      label="Add to queue"
      onClick={(e) => {
        e.stopPropagation();
        addToQueue(song);
      }}
    />
  );
}

/** Go to the song's artist — not offered inside that artist's own view. */
export function GoToArtistAction({ row }: ItemActionProps<JukeboxSong>) {
  const { scope, artistLink } = useSongScope();
  const artistId = row.artistId;
  if (artistId === null) return null;
  if (scope.kind === "artist" && scope.artistId === artistId) return null;
  const link = artistLink(artistId);
  return (
    <IconButton
      icon={artistIcon}
      label={`Go to ${row.artist ?? "the artist"}`}
      onClick={(e) => {
        e.stopPropagation();
        link.open({ keepOthers: e.altKey });
      }}
    />
  );
}

/** Open the song where it lives: its YouTube page, else its own link. */
export function OpenSourceAction({ row }: ItemActionProps<JukeboxSong>) {
  const url = row.youtubeId === null ? row.url : youtubeWatchUrl(row.youtubeId);
  return (
    <NewTabButton
      href={url}
      label={
        row.youtubeId === null ? `Open on ${row.source}` : "Open on YouTube"
      }
    />
  );
}

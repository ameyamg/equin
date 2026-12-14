import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { ControlSizeProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import { useSession } from "@plugins/apps/plugins/sonata/plugins/session/web";
import { useSonataApp } from "@plugins/apps/plugins/sonata/plugins/shell/web";
import type { Song } from "../../core";
import { useSonataPlayback } from "../use-playback";
import { symbol } from "@plugins/ui/plugins/icons/core";

const pauseIcon = symbol("pause");
const playArrowIcon = symbol("play-arrow");

/**
 * Is this song the one playing? The Play action's `useActive`: while it is,
 * the action rests (stays painted without hover) in every view — so the
 * playing card keeps its Pause button.
 */
export function useSongPlaying(song: Song): boolean {
  const { currentSongId } = useSonataApp();
  const { isPlaying } = useSession();
  return currentSongId === song.id && isPlaying;
}

/**
 * The library's primary per-song action: Play / Pause in the background (no
 * navigation) via the shared transport, Pause while the row's song is the one
 * playing. A plain `IconButton`: in the `primary` slot (over a card's cover or
 * a list thumbnail) the slot draws it as the round filled button; in the
 * `cluster` (the table) it is a `sm` icon button among the row's actions.
 * The click never activates the row (stopPropagation), so it won't open the
 * full player. It only asks: the
 * surface's background-play host plays the song once its sources answered,
 * whether or not this row is still mounted.
 */
export function PlaySongAction({ row, placement }: ItemActionProps<Song>) {
  const { togglePlaySong, currentSongId, isPlaying } = useSonataPlayback();
  const isThisPlaying = currentSongId === row.id && isPlaying;
  const button = (
    <IconButton
      icon={isThisPlaying ? pauseIcon : playArrowIcon}
      label={isThisPlaying ? "Pause" : "Play"}
      onClick={(e) => {
        e.stopPropagation();
        togglePlaySong({ id: row.id, title: row.title });
      }}
    />
  );
  return placement === "primary" ? (
    button
  ) : (
    <ControlSizeProvider size="sm">{button}</ControlSizeProvider>
  );
}

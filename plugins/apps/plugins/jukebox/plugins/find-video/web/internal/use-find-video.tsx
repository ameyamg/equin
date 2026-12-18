import { useCallback } from "react";
import { useOpenDialog } from "@plugins/primitives/plugins/overlay/plugins/imperative-dialog/web";
import {
  FindVideoDialog,
  type FindVideoSong,
} from "../components/find-video-dialog";

/**
 * Opens the Find a new video dialog for `songs` — one removed song (a row's
 * Find video, its info card's Find a new video), or a list reviewed one by
 * one ("2 of 5", Skip). Resolves when it closes.
 */
export function useFindVideo(): (
  songs: readonly FindVideoSong[],
) => Promise<void> {
  const openDialog = useOpenDialog();
  return useCallback(
    async (songs) => {
      if (songs.length === 0) throw new Error("useFindVideo: no song given");
      await openDialog(
        (close) => <FindVideoDialog songs={songs} onClose={close} />,
        { size: "lg", className: "h-[45rem]" },
      );
    },
    [openDialog],
  );
}

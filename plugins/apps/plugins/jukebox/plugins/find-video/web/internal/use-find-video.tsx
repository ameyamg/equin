import { useCallback } from "react";
import { useOpenDialog } from "@plugins/primitives/plugins/overlay/plugins/imperative-dialog/web";
import {
  FindVideoDialog,
  type FindVideoSong,
} from "../components/find-video-dialog";

/** What a review of several songs does once walked to its end. */
export interface FindVideoOptions {
  /** Called when the last song was used or skipped (not on a close half-way): say what was reviewed. */
  readonly onReviewed?: () => void;
}

/**
 * Opens the Find a new video dialog for `songs` — one removed song (a row's
 * Find video, its info card's Find a new video), or a list reviewed one by
 * one ("2 of 5", Skip). Resolves when it closes.
 */
export function useFindVideo(): (
  songs: readonly FindVideoSong[],
  options?: FindVideoOptions,
) => Promise<void> {
  const openDialog = useOpenDialog();
  return useCallback(
    async (songs, options) => {
      if (songs.length === 0) throw new Error("useFindVideo: no song given");
      await openDialog(
        (close) => (
          <FindVideoDialog
            songs={songs}
            onReviewed={options?.onReviewed}
            onClose={close}
          />
        ),
        { size: "lg", className: "h-[45rem]" },
      );
    },
    [openDialog],
  );
}

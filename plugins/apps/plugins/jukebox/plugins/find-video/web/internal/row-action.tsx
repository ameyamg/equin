import type { ReactNode } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  isDeadVideo,
  type JukeboxSong,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { useFindVideo } from "./use-find-video";

const findIcon = symbol("refresh");

/** Find video — a removed song's one row action (in place of play next / queue). */
export function FindVideoAction({
  row,
}: ItemActionProps<JukeboxSong>): ReactNode {
  const findVideo = useFindVideo();
  if (!isDeadVideo(row.videoStatus)) return null;
  return (
    <Button
      variant="ghost"
      shape="pill"
      className="text-primary-text"
      tooltip="Find a new video"
      onClick={(e) => {
        e.stopPropagation();
        void findVideo([row]);
      }}
    >
      <Icon icon={findIcon} /> Find video
    </Button>
  );
}

/** The info card's Find a new video, at the end of its dead-video notice. */
export function FindVideoInfoAction({
  song,
}: {
  song: JukeboxSong;
}): ReactNode {
  const findVideo = useFindVideo();
  return (
    <Button onClick={() => void findVideo([song])}>
      <Icon icon={findIcon} /> Find a new video
    </Button>
  );
}

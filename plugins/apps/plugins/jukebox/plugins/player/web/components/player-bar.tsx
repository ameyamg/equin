import { useState, type ReactNode } from "react";
import { useSurfaceShown } from "@plugins/apps-core/plugins/tabs/web";
import { useConfig, useSetConfig } from "@plugins/config_v2/web";
import {
  youtubeThumbnailUrl,
  youtubeWatchUrl,
} from "@plugins/integrations/plugins/youtube/core";
import { useLive } from "@plugins/network/plugins/live/web";
import { matchResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Bar } from "@plugins/primitives/plugins/bar/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { InlinePopover } from "@plugins/primitives/plugins/overlay/plugins/popover/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { jukeboxSongs } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { useAddSong } from "@plugins/apps/plugins/jukebox/plugins/library-core/web";
import { currentEntry, playableOf, type QueueSong } from "../../core";
import { jukeboxPlayerConfig } from "../../shared/config";
import { usePlayerState } from "../internal/pick-state";
import { usePlayback } from "../internal/store";
import {
  useJukeboxTransport,
  type JukeboxTransport,
} from "../internal/transport";
import { QueuePanel } from "./queue-panel";
import { VideoCard } from "./video-card";

const previousIcon = symbol("skip-previous");
const nextIcon = symbol("skip-next");
const playIcon = symbol("play-arrow");
const pauseIcon = symbol("pause");
const queueIcon = symbol("queue-music");
const videoIcon = symbol("smart-display");
const autoplayIcon = symbol("all-inclusive");
const saveIcon = symbol("add");

/** What the bar shows as playing: the queue's song, or the Mix's pick. */
interface NowShown {
  readonly title: string;
  readonly artist: string | null;
  readonly youtubeId: string | null;
  /** A Mix pick: its id, for ＋ Save (null for a queue song). */
  readonly pickId: string | null;
}

/**
 * The player bar, under every Jukebox view (`JukeboxShell.Footer`): what
 * plays (thumbnail — it toggles the video —, title, artist), ⏮ ▶ ⏭, where it
 * plays from ("Playing from Electro · 3 / 40", or "∞ YouTube autoplay · after
 * <song>"), ＋ Save on a Mix pick not in the library, the Autoplay switch,
 * the queue and the video. Reports the app on screen to the music service.
 */
export function PlayerBar(): ReactNode {
  const transport = useJukeboxTransport({ shown: useSurfaceShown() });
  const { queue, controller } = usePlayback();
  const pick = usePlayerState(controller);
  const [video, setVideo] = useState(false);
  const entry = currentEntry(queue);

  if (entry === null) return <IdleBar transport={transport} />;

  const inMix = queue.mix !== null;
  const now: NowShown = inMix
    ? {
        title:
          pick.kind === "ready" && pick.title !== null
            ? pick.title
            : "Finding what YouTube plays next…",
        artist: pick.kind === "ready" ? pick.channel : null,
        youtubeId: pick.kind === "loading" ? null : pick.videoId,
        pickId: pick.kind === "loading" ? null : pick.videoId,
      }
    : {
        title: entry.song.title,
        artist: entry.song.artist,
        youtubeId: entry.song.youtubeId,
        pickId: null,
      };

  return (
    <Stack gap="none">
      {video ? (
        <Stack direction="row" gap="none" justify="end">
          <VideoCard />
        </Stack>
      ) : null}
      <Bar tier="subpane" className="border-t border-border bg-background">
        <Line className="w-full gap-md">
          <button
            type="button"
            className={`${rigidClass()} aspect-video w-20 rounded-md bg-muted`}
            aria-label={video ? "Hide the video" : "Show the video"}
            onClick={() => setVideo((v) => !v)}
          >
            {now.youtubeId !== null ? (
              <img
                src={youtubeThumbnailUrl(now.youtubeId, "mq")}
                alt=""
                className="size-full rounded-md object-cover"
              />
            ) : null}
          </button>
          <Fill>
            <Stack gap="none">
              <Line>
                <Text variant="label">{now.title}</Text>
              </Line>
              <Line>
                <Text variant="caption" tone="muted">
                  {now.artist ?? "Unknown artist"}
                </Text>
              </Line>
            </Stack>
          </Fill>
          <IconButton
            icon={previousIcon}
            label="Previous"
            onClick={transport.previous}
          />
          <IconButton
            icon={transport.playing ? pauseIcon : playIcon}
            label={transport.playing ? "Pause" : "Play"}
            onClick={transport.toggle}
          />
          <IconButton icon={nextIcon} label="Next" onClick={transport.next} />
          <Fill>
            <Line>
              <Text variant="caption" tone="muted">
                {queue.mix !== null
                  ? `∞ YouTube autoplay · after ${queue.mix.seed.title}`
                  : `Playing from ${queue.scope ?? "Queue"} · ${queue.index + 1} / ${queue.entries.length}`}
              </Text>
            </Line>
          </Fill>
          {now.pickId !== null ? (
            <SaveButton videoId={now.pickId} title={now.title} />
          ) : null}
          <AutoplaySwitch />
          <InlinePopover
            side="top"
            align="end"
            width="lg"
            layout="fill"
            trigger={<IconButton icon={queueIcon} label="Queue" />}
          >
            <QueuePanel transport={transport} />
          </InlinePopover>
          <IconButton
            icon={videoIcon}
            label={video ? "Hide the video" : "Show the video"}
            active={video}
            onClick={() => setVideo((v) => !v)}
          />
        </Line>
      </Bar>
    </Stack>
  );
}

/** ∞ Autoplay: when the queue ends, YouTube's Mix keeps playing. */
function AutoplaySwitch(): ReactNode {
  const { autoplay } = useConfig(jukeboxPlayerConfig);
  const setConfig = useSetConfig(jukeboxPlayerConfig);
  return (
    <IconButton
      icon={autoplayIcon}
      active={autoplay}
      label={
        autoplay
          ? "Autoplay on: when the queue ends, YouTube's Mix keeps playing"
          : "Autoplay off: playback stops when the queue ends"
      }
      onClick={() => setConfig("autoplay", !autoplay)}
    />
  );
}

/**
 * ＋ Save on a Mix pick: adds it to the library's inbox. Shown only while the
 * pick is not a song already (looked up live by its YouTube id).
 */
function SaveButton({
  videoId,
  title,
}: {
  videoId: string;
  title: string;
}): ReactNode {
  const known = useLive(jukeboxSongs, {
    where: { youtubeId: videoId },
    count: true,
  });
  const addSong = useAddSong();
  const toast = useToast();
  // Only a pick known NOT to be a song offers Save: while the lookup loads
  // or failed, nothing.
  return matchResource(known, {
    loading: () => null,
    error: () => null,
    ready: (count) =>
      count > 0 ? null : (
        <Button
          variant="ghost"
          onClick={async () => {
            await addSong.mutateAsync({
              body: { url: youtubeWatchUrl(videoId), title },
            });
            toast({
              type: "jukebox-pick-saved",
              title: `Saved to the inbox · ${title}`,
              description: "",
              category: "confirmations",
            });
          }}
        >
          <Icon icon={saveIcon} /> Save
        </Button>
      ),
  });
}

/**
 * The bar before anything has played: a way to start — the library's most
 * recently saved songs (the library views start playback too).
 */
function IdleBar({ transport }: { transport: JukeboxTransport }): ReactNode {
  const recent = useLive(jukeboxSongs, {
    orderBy: [["addedAt", "desc"]],
    limit: 100,
  });
  return (
    <Bar tier="subpane" className="border-t border-border bg-background">
      <Line className="w-full gap-md">
        <Fill>
          <Text variant="caption" tone="muted">
            Nothing playing
          </Text>
        </Fill>
        {matchResource(recent, {
          loading: () => null,
          ready: (rows) => {
            const songs: QueueSong[] = rows.flatMap((s) => {
              const p = playableOf(s);
              return p.kind === "playable" ? [p.song] : [];
            });
            return songs.length === 0 ? null : (
              <Button
                variant="ghost"
                onClick={() => transport.playList(songs, 0, "Recently saved")}
              >
                <Icon icon={playIcon} /> Play recently saved
              </Button>
            );
          },
        })}
      </Line>
    </Bar>
  );
}

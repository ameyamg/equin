import type { ReactNode } from "react";
import { youtubeThumbnailUrl } from "@plugins/integrations/plugins/youtube/core";
import { useLive } from "@plugins/network/plugins/live/web";
import { Row } from "@plugins/primitives/plugins/css/plugins/row/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { useConfig } from "@plugins/config_v2/web";
import { jukeboxSongs } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { jukeboxPlayerConfig } from "../../shared/config";
import { usePlayerState } from "../internal/pick-state";
import { usePlayback } from "../internal/store";
import type { JukeboxTransport } from "../internal/transport";

/** How many of the queue's next entries (and of the Mix's picks) are listed. */
const SHOWN = 60;

/**
 * The queue panel: up next from the song playing (a refused one marked
 * "Not playable", skipped), a click plays an entry, and the tail says the Mix
 * follows with Autoplay on. In the Mix: its picks from the one playing, each
 * "In your library" or "From YouTube", a click plays it.
 */
export function QueuePanel({
  transport,
}: {
  transport: JukeboxTransport;
}): ReactNode {
  const { queue } = usePlayback();
  const { autoplay } = useConfig(jukeboxPlayerConfig);
  if (queue.mix !== null) {
    return <MixPicks seedTitle={queue.mix.seed.title} transport={transport} />;
  }
  const upNext = queue.entries
    .map((entry, index) => ({ entry, index }))
    .slice(Math.max(queue.index, 0), Math.max(queue.index, 0) + SHOWN);
  return (
    <Stack gap="none">
      <PanelHeading>
        Up next{queue.scope !== null ? ` · ${queue.scope}` : ""}
      </PanelHeading>
      {upNext.map(({ entry, index }) => (
        <QueueRow
          key={entry.key}
          youtubeId={entry.song.youtubeId}
          title={entry.song.title}
          sub={
            entry.refused
              ? "Not playable — skipped"
              : (entry.song.artist ?? "Unknown artist")
          }
          current={index === queue.index}
          dimmed={entry.refused}
          onPlay={() => transport.jump(index)}
        />
      ))}
      {autoplay ? (
        <PanelHeading>∞ Then YouTube's Mix keeps playing</PanelHeading>
      ) : null}
    </Stack>
  );
}

function MixPicks({
  seedTitle,
  transport,
}: {
  seedTitle: string;
  transport: JukeboxTransport;
}): ReactNode {
  const { controller } = usePlayback();
  const pick = usePlayerState(controller);
  const playlist = pick.kind === "loading" ? null : pick.playlist;
  if (playlist === null) {
    return (
      <PanelHeading>
        Finding what YouTube plays after “{seedTitle}”…
      </PanelHeading>
    );
  }
  const picks = playlist.ids
    .map((id, index) => ({ id, index }))
    .slice(playlist.index, playlist.index + SHOWN);
  return (
    <Stack gap="none">
      <PanelHeading>Up next · YouTube Mix after “{seedTitle}”</PanelHeading>
      <KnownPicks ids={picks.map((p) => p.id)}>
        {(known) =>
          picks.map(({ id, index }) => {
            const song = known.get(id);
            const current = index === playlist.index;
            return (
              <QueueRow
                key={`${index}-${id}`}
                youtubeId={id}
                title={
                  song?.title ??
                  (current && pick.kind === "ready" && pick.title !== null
                    ? pick.title
                    : "From YouTube")
                }
                sub={
                  song !== undefined ? "In your library" : "Not in your library"
                }
                current={current}
                dimmed={false}
                onPlay={() => transport.playMixAt(index)}
              />
            );
          })
        }
      </KnownPicks>
    </Stack>
  );
}

/** The Mix's picks that are library songs, by YouTube id (read live). */
function KnownPicks({
  ids,
  children,
}: {
  ids: readonly string[];
  children: (known: ReadonlyMap<string, { title: string }>) => ReactNode;
}): ReactNode {
  const songs = useLive(jukeboxSongs, {
    where: { youtubeId: { in: [...ids] } },
    limit: SHOWN,
  });
  const known = new Map<string, { title: string }>();
  if (songs.status === "ready") {
    for (const s of songs.data) {
      if (s.youtubeId !== null) known.set(s.youtubeId, { title: s.title });
    }
  }
  return children(known);
}

function PanelHeading({ children }: { children: ReactNode }): ReactNode {
  return (
    <Row>
      <Text variant="eyebrow" tone="muted">
        {children}
      </Text>
    </Row>
  );
}

function QueueRow({
  youtubeId,
  title,
  sub,
  current,
  dimmed,
  onPlay,
}: {
  youtubeId: string;
  title: string;
  sub: string;
  current: boolean;
  dimmed: boolean;
  onPlay: () => void;
}): ReactNode {
  return (
    <Row onClick={onPlay} selected={current}>
      <Fill>
        <Line className={`gap-sm ${dimmed ? "opacity-50" : ""}`}>
          <img
            src={youtubeThumbnailUrl(youtubeId, "default")}
            alt=""
            className={`${rigidClass()} aspect-video w-14 rounded-sm object-cover`}
          />
          <Fill>
            <Stack gap="none">
              <Line>
                <Text variant="label">{title}</Text>
              </Line>
              <Line>
                <Text variant="caption" tone="muted">
                  {sub}
                </Text>
              </Line>
            </Stack>
          </Fill>
        </Line>
      </Fill>
    </Row>
  );
}

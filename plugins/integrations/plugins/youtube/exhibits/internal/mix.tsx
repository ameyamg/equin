import { useState } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { youtubeMixList } from "../../core";
import { YouTubePlayer } from "../../web/components/youtube-player";
import {
  useYouTubePlayer,
  useYouTubePlayerState,
} from "../../web/internal/hooks";

/** A seed song that allows embedding. */
const SEED = "dQw4w9WgXcQ";

/**
 * The Jukebox's hand-over, standalone: the seed video plays on its own, then
 * "Continue with its Mix" loads YouTube's Mix for it from entry 1 — and the
 * readout follows the entry playing (title, channel, index, up next), with
 * previous / next / pick an entry, and "Skip to its last seconds" to watch
 * the Mix move on by itself. Muted, so it may start by itself.
 */
export default function MixExhibit() {
  const player = useYouTubePlayer();
  const state = useYouTubePlayerState(player);
  const [mix, setMix] = useState(false);
  const playlist = state.kind === "loading" ? null : state.playlist;
  const media = mix
    ? ({ playlist: { list: youtubeMixList(SEED), index: 1 } } as const)
    : ({ videoId: SEED, loop: null } as const);
  return (
    <Stack direction="col" gap="sm" className="p-lg">
      <div className="aspect-video w-full">
        <YouTubePlayer
          controller={player}
          {...media}
          autoplay
          audio={{ volume: 50, muted: true }}
        />
      </div>
      <Stack direction="row" gap="xs">
        <Button onClick={() => setMix((m) => !m)}>
          {mix ? "Back to the seed" : "Continue with its Mix"}
        </Button>
        <Button
          disabled={state.kind !== "ready"}
          onClick={() => (player.isPlaying ? player.pause() : player.play())}
        >
          {state.kind === "ready" && state.playing ? "Pause" : "Play"}
        </Button>
        <Button disabled={playlist === null} onClick={() => player.previous()}>
          Previous
        </Button>
        <Button disabled={playlist === null} onClick={() => player.next()}>
          Next
        </Button>
        <Button
          disabled={state.kind !== "ready" || state.duration === null}
          onClick={() => {
            if (state.kind === "ready" && state.duration !== null) {
              player.seek(state.duration - 3);
            }
          }}
        >
          Skip to its last seconds
        </Button>
      </Stack>
      <Text data-testid="yt-state">
        {state.kind === "loading"
          ? "Loading…"
          : `${state.kind === "ready" ? `${state.videoId} · ${state.title ?? "(title not known yet)"} · ${state.channel ?? "(channel not known yet)"} · ${state.duration === null ? "(length not known yet)" : `${Math.round(state.duration)} s`}` : `error ${state.code} · ${state.videoId ?? "no entry"}`}${
              playlist === null
                ? " · single video"
                : ` · entry ${playlist.index} of ${playlist.ids.length}`
            }`}
      </Text>
      {playlist !== null && (
        <Cluster gap="2xs">
          {playlist.ids
            .slice(playlist.index + 1, playlist.index + 6)
            .map((id, i) => (
              <Button
                key={id}
                variant="ghost"
                onClick={() => player.playAt(playlist.index + 1 + i)}
              >
                {id}
              </Button>
            ))}
        </Cluster>
      )}
    </Stack>
  );
}

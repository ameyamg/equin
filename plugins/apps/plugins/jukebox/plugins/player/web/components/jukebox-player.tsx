import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  YouTubePlayer,
  useYouTubePlayer,
  useYouTubePlayerState,
} from "@plugins/integrations/plugins/youtube/web";
import {
  youtubeMixList,
  youtubeThumbnailUrl,
} from "@plugins/integrations/plugins/youtube/core";
import { useMediaSession } from "@plugins/media/plugins/media-session/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import type { BackgroundMusicPlayerProps } from "@plugins/music/plugins/background/web";
import { useReportVideoRefused } from "@plugins/apps/plugins/jukebox/plugins/library-core/web";
import { currentEntry, markRefused } from "../../core";
import {
  parkingElement,
  peekQueue,
  placeStage,
  setController,
  setQueue,
  stageElement,
  usePlayback,
} from "../internal/store";
import { useJukeboxTransport } from "../internal/transport";

/**
 * The Jukebox's one YouTube player — the `jukebox` background music source's
 * `Player`, rendered by the service at the page root while the Jukebox is
 * the music it plays (or warm, idle, while the music button's panel is open),
 * so playback outlives the app's views. It draws nothing in place: the iframe
 * is portalled into the stage, parked off screen until the video card moves
 * it on screen.
 *
 * - The queue's song plays as one video; past the queue's end with Autoplay
 *   on, YouTube's Mix for its last song (`youtubeMixList`, from its pick 1).
 * - `playing` (the service's) plays and pauses it; a new song starts by
 *   itself only while playing.
 * - A song that ends moves the queue on (the Mix moves by itself).
 * - A video YouTube refuses is reported (the dead-video ledger checks it
 *   with oEmbed too), marked in the queue and skipped; in the Mix, skipped.
 * - The browser's media session: title, artist, thumbnail, play / pause /
 *   next / previous / stop.
 * - The music button's volume (`gain`) is YouTube's level.
 */
export function JukeboxPlayer({
  playing,
  gain,
}: BackgroundMusicPlayerProps): ReactNode {
  // The music button's volume, as YouTube's 0–100 level.
  const audio = { volume: Math.round(gain * 100), muted: false };
  const controller = useYouTubePlayer();
  const { queue } = usePlayback();
  const transport = useJukeboxTransport();
  const report = useReportVideoRefused();
  const state = useYouTubePlayerState(controller);

  useEffect(() => {
    setController(controller);
    return () => setController(null);
  }, [controller]);

  // The parking spot, on <body> while a player exists. Runs after a video
  // card's own layout effect (a parent's runs last), so a card mounted in the
  // same commit already holds the stage.
  useLayoutEffect(() => {
    const parking = parkingElement();
    document.body.appendChild(parking);
    if (!stageElement().isConnected) placeStage(parking);
    return () => parking.remove();
  }, []);

  // Play / pause as the service says, when it changes. A video loaded while
  // playing starts by itself (`autoplay`): a `play()` on top of that load
  // would re-cue the video not started yet, and a dead one is then never
  // reported. A change while the player is not ready (a Mix loading) is
  // applied once it is: `applied` moves only when the player was driven.
  const applied = useRef(playing);
  const ready = state.kind === "ready";
  useEffect(() => {
    if (applied.current === playing || !ready) return;
    applied.current = playing;
    if (playing && !controller.isPlaying) controller.play();
    if (!playing && controller.isPlaying) controller.pause();
  }, [playing, ready, controller]);

  const entry = currentEntry(queue);
  const mixSeed = queue.mix?.seed ?? null;

  // The next entry is the same video (Play next on the song playing): the
  // player's media does not change, so it is played again from the start.
  const playingRef = useLatestRef(playing);
  const lastEntry = useRef<{ key: number; youtubeId: string } | null>(null);
  useEffect(() => {
    if (entry === null || mixSeed !== null) {
      lastEntry.current = null;
      return;
    }
    const last = lastEntry.current;
    lastEntry.current = { key: entry.key, youtubeId: entry.song.youtubeId };
    if (
      last === null ||
      last.key === entry.key ||
      last.youtubeId !== entry.song.youtubeId ||
      controller.getSnapshot().kind !== "ready"
    ) {
      return;
    }
    controller.seek(0);
    if (playingRef.current) controller.play();
  }, [entry, mixSeed, controller]);

  const onStateChange = (s: string) => {
    if (s !== "ended") return;
    // The Mix ran out (YouTube's Mix rarely does): stop.
    if (peekQueue().mix !== null) {
      transport.pause();
      return;
    }
    // Only the end of the entry playing moves on: a late end of the video
    // before (Next pressed as it ended) is not a second step.
    const snap = controller.getSnapshot();
    const now = currentEntry(peekQueue());
    if (snap.kind !== "ready" || now?.song.youtubeId !== snap.videoId) return;
    transport.ended();
  };
  const onError = (code: number) => {
    const snap = controller.getSnapshot();
    const videoId = snap.kind === "error" ? snap.videoId : null;
    if (videoId !== null) {
      report.mutate({ params: { videoId }, body: { code } });
    }
    const q = peekQueue();
    if (q.mix !== null) {
      // A refused pick is skipped; a Mix refused whole has nothing to skip to.
      if (snap.kind === "error" && snap.playlist !== null) controller.next();
      else transport.pause();
      return;
    }
    const now = currentEntry(q);
    if (now === null || now.song.youtubeId !== videoId) return;
    setQueue(markRefused(q, now.key));
    transport.ended();
  };

  // What plays, for the media session: the queue's song, or the Mix's pick.
  const title =
    mixSeed !== null
      ? state.kind === "ready"
        ? (state.title ?? "YouTube autoplay")
        : "YouTube autoplay"
      : (entry?.song.title ?? "");
  const artist =
    mixSeed !== null
      ? state.kind === "ready"
        ? (state.channel ?? "")
        : ""
      : (entry?.song.artist ?? "");
  const videoId =
    mixSeed !== null
      ? state.kind === "loading"
        ? null
        : state.videoId
      : (entry?.song.youtubeId ?? null);
  useMediaSession(
    entry === null
      ? null
      : {
          title,
          artist: artist === "" ? "Jukebox" : artist,
          artwork:
            videoId === null
              ? []
              : [
                  {
                    url: youtubeThumbnailUrl(videoId),
                    sizes: "480x360",
                    type: "image/jpeg",
                  },
                ],
          playing,
          actions: {
            play: transport.play,
            pause: transport.pause,
            nexttrack: transport.next,
            previoustrack: transport.previous,
          },
        },
  );

  if (entry === null) return null;
  return createPortal(
    mixSeed !== null ? (
      <YouTubePlayer
        controller={controller}
        playlist={{ list: youtubeMixList(mixSeed.youtubeId), index: 1 }}
        autoplay={playing}
        audio={audio}
        onStateChange={onStateChange}
        onError={onError}
      />
    ) : (
      <YouTubePlayer
        controller={controller}
        videoId={entry.song.youtubeId}
        loop={null}
        autoplay={playing}
        audio={audio}
        onStateChange={onStateChange}
        onError={onError}
      />
    ),
    stageElement(),
  );
}

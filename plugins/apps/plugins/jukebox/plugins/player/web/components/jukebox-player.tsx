import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
import {
  useRecordListen,
  useReportVideoRefused,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/web";
import { jukeboxPlaylist } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { currentEntry, ListenTracker, markRefused, playList } from "../../core";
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
 * - Asked to play with nothing queued (no queue was ever played in this
 *   browser: the music button's panel offers the Jukebox anyway), it plays
 *   the whole library shuffled.
 * - Each queue entry heard is a listen (`ListenTracker`): a play once heard
 *   for its threshold or to its end, a skip when left before. The Mix's
 *   picks are not library songs: not counted.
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

  // Nothing queued yet (no queue was ever played in this browser), and asked
  // to play: the whole library, shuffled. Read only while that is so.
  const empty = entry === null;
  const library = useLive(
    jukeboxPlaylist,
    playing && empty ? LIBRARY_QUERY : null,
  );
  // Not read (or not answered yet): nothing to start. A failed read is thrown.
  const librarySongs = foldResource(library, {
    loading: () => null,
    error: (error) => {
      throw error;
    },
    ready: (playlist) => playlist.songs,
  });
  useEffect(() => {
    if (librarySongs === null || !playing || !empty) return;
    if (librarySongs.length === 0) {
      transport.pause();
      throw new Error("Nothing in the Jukebox library plays on YouTube");
    }
    setQueue(
      playList(peekQueue(), shuffled(librarySongs), 0, LIBRARY_SCOPE_NAME),
    );
  }, [librarySongs, playing, empty, transport]);

  // Listens: the tracker follows the queue's entry playing (none in the Mix).
  const { mutate: recordListen } = useRecordListen();
  const [tracker] = useState(() => new ListenTracker());
  useEffect(() => {
    tracker.setRecorder((songId, kind) =>
      recordListen({ params: { id: songId }, body: { kind } }),
    );
  }, [tracker, recordListen]);
  const entryKey = entry?.key ?? null;
  const entrySongId = entry?.song.id ?? null;
  useEffect(() => {
    if (entryKey !== null && entrySongId !== null && mixSeed === null) {
      tracker.enter(entryKey, entrySongId);
    } else {
      tracker.leave();
    }
  }, [tracker, entryKey, entrySongId, mixSeed]);
  useEffect(() => () => tracker.leave(), [tracker]);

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
    // The listen: only a report about the queue's entry playing (not a late
    // one about the video before, not the Mix's).
    const at = controller.getSnapshot();
    const q = peekQueue();
    const isEntry =
      q.mix === null &&
      at.kind === "ready" &&
      currentEntry(q)?.song.youtubeId === at.videoId;
    if (s === "playing") {
      if (isEntry) tracker.playing(at.duration);
    } else if (s === "ended") {
      if (isEntry) tracker.ended();
    } else {
      tracker.stopped();
    }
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
    tracker.refused();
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

/** The whole library, as the playlist read asks for it. */
const LIBRARY_QUERY = { scope: { kind: "all" } } as const;
/** What the player bar says a shuffled library plays from (Listen's Shuffle everything). */
const LIBRARY_SCOPE_NAME = "Everything";

/** A uniformly shuffled copy (Fisher–Yates). */
function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

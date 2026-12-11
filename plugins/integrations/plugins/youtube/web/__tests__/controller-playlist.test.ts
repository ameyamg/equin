/**
 * The controller over a fake IFrame API player: a playlist source loads with
 * `loadPlaylist` / `cuePlaylist`, the state follows the entry the player
 * reports (a new entry is a new video: its duration and announcements start
 * over), navigation reaches the player, and a single video still loads by id.
 */

import { describe, expect, it, vi } from "vitest";
import {
  YouTubePlayerControllerImpl,
  YouTubePlayerNotReadyError,
  type YouTubeSource,
} from "../internal/controller";
import type {
  YTNamespace,
  YTPlayer,
  YTPlayerOptions,
} from "../internal/iframe-api";

const CODES = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

/** What the fake player answers; the test moves it and reports state changes. */
interface FakeState {
  playlist: string[] | null;
  index: number;
  data: { video_id: string; title: string; author: string };
  duration: number;
  state: number;
}

function setup() {
  const fake: FakeState = {
    playlist: null,
    index: -1,
    data: { video_id: "", title: "", author: "" },
    duration: 0,
    state: CODES.UNSTARTED,
  };
  let options: YTPlayerOptions | null = null;
  const player = {
    playVideo: vi.fn(),
    pauseVideo: vi.fn(),
    seekTo: vi.fn(),
    getCurrentTime: () => 0,
    getDuration: () => fake.duration,
    getPlaybackRate: () => 1,
    setPlaybackRate: vi.fn(),
    getAvailablePlaybackRates: () => [1],
    getPlayerState: () => fake.state,
    setVolume: vi.fn(),
    mute: vi.fn(),
    unMute: vi.fn(),
    loadVideoById: vi.fn(),
    cueVideoById: vi.fn(),
    loadPlaylist: vi.fn(),
    cuePlaylist: vi.fn(),
    nextVideo: vi.fn(),
    previousVideo: vi.fn(),
    playVideoAt: vi.fn(),
    getPlaylist: () => fake.playlist,
    getPlaylistIndex: () => fake.index,
    getVideoData: () => fake.data,
    getIframe: () => document.createElement("iframe"),
    destroy: vi.fn(),
  } satisfies YTPlayer;
  const yt: YTNamespace = {
    Player: class {
      constructor(_el: HTMLElement, o: YTPlayerOptions) {
        options = o;
        return player;
      }
    } as unknown as YTNamespace["Player"],
    PlayerState: CODES,
  };
  const controller = new YouTubePlayerControllerImpl();
  const onReady = vi.fn();
  const onPlaying = vi.fn();
  controller.setCallbacks(() => ({ onReady, onPlaying }));
  controller.attach(yt, document.createElement("div"), { controls: false });
  const report = (code: number) => {
    fake.state = code;
    options?.events?.onStateChange?.({ target: player, data: code });
  };
  const ready = () => options?.events?.onReady?.({ target: player });
  const refuse = (code: number) =>
    options?.events?.onError?.({ target: player, data: code });
  /** The player moved to entry `index` (its metadata loaded). */
  const enter = (index: number, title: string) => {
    fake.index = index;
    const id = fake.playlist?.[index] ?? "";
    fake.data = { video_id: id, title, author: `${title} channel` };
    fake.duration = 100 + index;
  };
  return {
    fake,
    player,
    controller,
    report,
    ready,
    refuse,
    enter,
    onReady,
    onPlaying,
  };
}

const MIX: YouTubeSource = {
  media: { kind: "playlist", list: "RDseedseedsee", index: 1 },
  loop: null,
  autoplay: true,
  audio: null,
};

const IDS = ["seedseedsee", "aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"];

describe("a playlist source", () => {
  it("loads the playlist and stays loading until the player names an entry", () => {
    const t = setup();
    t.controller.setSource(MIX);
    t.ready();
    expect(t.player.loadPlaylist).toHaveBeenCalledWith({
      list: "RDseedseedsee",
      listType: "playlist",
      index: 1,
      startSeconds: 0,
    });
    expect(t.controller.getSnapshot()).toEqual({ kind: "loading" });
    expect(() => t.controller.next()).toThrow(YouTubePlayerNotReadyError);
  });

  it("follows the entry playing, each a new video", () => {
    const t = setup();
    t.controller.setSource(MIX);
    t.ready();
    t.fake.playlist = IDS;
    t.enter(1, "A");
    t.report(CODES.UNSTARTED);
    t.report(CODES.PLAYING);
    expect(t.controller.getSnapshot()).toMatchObject({
      kind: "ready",
      videoId: "aaaaaaaaaaa",
      title: "A",
      channel: "A channel",
      playlist: { list: "RDseedseedsee", ids: IDS, index: 1 },
      started: true,
      duration: 101,
    });
    expect(t.onReady).toHaveBeenCalledTimes(1);
    expect(t.onPlaying).toHaveBeenCalledTimes(1);

    // The entry ends and YouTube moves on by itself.
    t.report(CODES.ENDED);
    t.enter(2, "B");
    t.report(CODES.UNSTARTED);
    expect(t.controller.getSnapshot()).toMatchObject({
      videoId: "bbbbbbbbbbb",
      title: "B",
      started: false,
      playlist: { index: 2 },
    });
    t.report(CODES.PLAYING);
    expect(t.onReady).toHaveBeenLastCalledWith(102);
    expect(t.onPlaying).toHaveBeenCalledTimes(2);
  });

  it("is an error with no entry when YouTube refuses the playlist before it loads", () => {
    const t = setup();
    t.controller.setSource(MIX);
    t.ready();
    t.refuse(100);
    expect(t.controller.getSnapshot()).toEqual({
      kind: "error",
      videoId: null,
      code: 100,
      playlist: null,
    });
  });

  it("does not take the title or length of the video before", () => {
    const t = setup();
    t.controller.setSource(MIX);
    t.ready();
    t.fake.playlist = IDS;
    t.fake.index = 1;
    t.fake.data = { video_id: "seedseedsee", title: "Seed", author: "S" };
    t.fake.duration = 213;
    t.report(CODES.UNSTARTED);
    expect(t.controller.getSnapshot()).toMatchObject({
      videoId: "aaaaaaaaaaa",
      title: null,
      channel: null,
      duration: null,
    });
    expect(t.onReady).not.toHaveBeenCalled();
  });

  it("navigates: next, previous, playAt in range", () => {
    const t = setup();
    t.controller.setSource(MIX);
    t.ready();
    t.fake.playlist = IDS;
    t.enter(1, "A");
    t.report(CODES.PLAYING);
    t.controller.next();
    t.controller.previous();
    t.controller.playAt(3);
    expect(t.player.nextVideo).toHaveBeenCalledTimes(1);
    expect(t.player.previousVideo).toHaveBeenCalledTimes(1);
    expect(t.player.playVideoAt).toHaveBeenCalledWith(3);
    expect(() => t.controller.playAt(4)).toThrow(RangeError);
  });

  it("an error names the refused entry and keeps the playlist, so next() can skip it", () => {
    const t = setup();
    t.controller.setSource(MIX);
    t.ready();
    t.fake.playlist = IDS;
    t.enter(1, "A");
    t.report(CODES.PLAYING);
    // YouTube moves to an entry it then refuses.
    t.enter(2, "B");
    t.refuse(150);
    expect(t.controller.getSnapshot()).toEqual({
      kind: "error",
      videoId: "bbbbbbbbbbb",
      code: 150,
      playlist: { list: "RDseedseedsee", ids: IDS, index: 2 },
    });
    t.controller.next();
    expect(t.player.nextVideo).toHaveBeenCalledTimes(1);
    t.enter(3, "C");
    t.report(CODES.UNSTARTED);
    expect(t.controller.getSnapshot()).toMatchObject({
      kind: "ready",
      videoId: "ccccccccccc",
    });
  });

  it("cues without autoplay, and a seek re-cues the playlist at the entry it holds", () => {
    const t = setup();
    t.controller.setSource({ ...MIX, autoplay: false });
    t.ready();
    expect(t.player.cuePlaylist).toHaveBeenCalledWith({
      list: "RDseedseedsee",
      listType: "playlist",
      index: 1,
      startSeconds: 0,
    });
    t.fake.playlist = IDS;
    t.enter(1, "A");
    t.report(CODES.CUED);
    t.controller.seek(30);
    expect(t.player.cuePlaylist).toHaveBeenLastCalledWith({
      list: "RDseedseedsee",
      listType: "playlist",
      index: 1,
      startSeconds: 30,
    });
    expect(t.player.seekTo).not.toHaveBeenCalled();
  });
});

describe("a single video", () => {
  it("loads by id, and the playlist navigation refuses it", () => {
    const t = setup();
    t.controller.setSource({
      media: { kind: "video", videoId: "seedseedsee" },
      loop: null,
      autoplay: true,
      audio: null,
    });
    t.ready();
    expect(t.player.loadVideoById).toHaveBeenCalledWith({
      videoId: "seedseedsee",
      startSeconds: 0,
    });
    t.fake.data = { video_id: "seedseedsee", title: "Seed", author: "S" };
    t.fake.duration = 200;
    t.report(CODES.PLAYING);
    expect(t.controller.getSnapshot()).toMatchObject({
      kind: "ready",
      videoId: "seedseedsee",
      title: "Seed",
      playlist: null,
    });
    expect(() => t.controller.next()).toThrow(/needs a playlist/);
  });

  it("switching from the video to its Mix loads the playlist in place", () => {
    const t = setup();
    t.controller.setSource({
      media: { kind: "video", videoId: "seedseedsee" },
      loop: null,
      autoplay: true,
      audio: null,
    });
    t.ready();
    t.controller.setSource(MIX);
    expect(t.player.loadPlaylist).toHaveBeenCalledTimes(1);
    expect(t.controller.getSnapshot()).toEqual({ kind: "loading" });
  });
});

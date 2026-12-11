import { useSyncExternalStore } from "react";
import type { YouTubePlayerController } from "@plugins/integrations/plugins/youtube/web";
import type { QueueState } from "../../core";
import { readSavedQueue, saveQueue } from "./saved-queue";

/**
 * The page's Jukebox playback: one queue for the whole page (every tab and
 * window of it — the app's views come and go, the queue stays), the
 * controller of the YouTube player while one is mounted (`JukeboxPlayer`, at
 * the page root, only while the source is current), and the stage the
 * player's iframe lives in.
 */

interface PlaybackSnapshot {
  readonly queue: QueueState;
  /** The mounted player's controller; null while no player is mounted. */
  readonly controller: YouTubePlayerController | null;
}

// eslint-disable-next-line scoped-store/no-module-mutable-store -- intentionally page-global: ONE jukebox queue per page, outliving the app's views (the point of background playback), held as one immutable snapshot like music/background's
let snap: PlaybackSnapshot | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The page's playback, starting from the last queue this browser played (`saved-queue`). */
function getSnapshot(): PlaybackSnapshot {
  snap ??= { queue: readSavedQueue(), controller: null };
  return snap;
}

export function usePlayback(): PlaybackSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function peekQueue(): QueueState {
  return getSnapshot().queue;
}

export function peekController(): YouTubePlayerController | null {
  return getSnapshot().controller;
}

/** Move the queue; it is kept as the last one played (`saved-queue`). */
export function setQueue(queue: QueueState): void {
  const now = getSnapshot();
  if (queue === now.queue) return;
  snap = { ...now, queue };
  saveQueue(queue);
  emit();
}

export function setController(controller: YouTubePlayerController | null) {
  const now = getSnapshot();
  if (controller === now.controller) return;
  snap = { ...now, controller };
  emit();
}

// ── The stage ────────────────────────────────────────────────────────────────
//
// The player's iframe is rendered into the STAGE, which is never re-created:
// it is MOVED (`Element.moveBefore`, state-preserving — the video neither
// reloads nor pauses) between the off-screen PARKING spot and the video card
// on screen. Sonata's recording player does the same.

let stage: HTMLDivElement | null = null;
let parking: HTMLDivElement | null = null;

export function stageElement(): HTMLDivElement {
  if (stage === null) {
    stage = document.createElement("div");
    stage.style.width = "100%";
    stage.style.height = "100%";
  }
  return stage;
}

/** Player-sized and fixed off screen — not hidden, so a parked video plays on. */
export function parkingElement(): HTMLDivElement {
  if (parking === null) {
    parking = document.createElement("div");
    parking.setAttribute("aria-hidden", "true");
    parking.inert = true;
    Object.assign(parking.style, {
      position: "fixed",
      top: "0",
      left: "-200vw",
      width: "320px",
      height: "180px",
      pointerEvents: "none",
    });
  }
  return parking;
}

/** Move the stage into `parent`, keeping the iframe's state when both are in the document. */
export function placeStage(parent: HTMLElement): void {
  const el = stageElement();
  if (el.parentNode === parent) return;
  if (el.isConnected && parent.isConnected) parent.moveBefore(el, null);
  else parent.appendChild(el);
}

/** Whether this browser moves a playing iframe without reloading it. */
export const canMoveStage: boolean =
  typeof Element !== "undefined" && "moveBefore" in Element.prototype;

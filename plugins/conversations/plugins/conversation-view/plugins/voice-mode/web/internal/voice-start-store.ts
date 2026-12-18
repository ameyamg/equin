import { useCallback, useSyncExternalStore } from "react";
import { clientLog } from "@plugins/primitives/plugins/log-channels/web";
import type { SpeechSessionState } from "@plugins/media/plugins/speech/web";
import {
  VOICE_START_OFF,
  voiceStart,
  type ListenPhase,
  type VoiceStartAction,
  type VoiceStartEvent,
  type VoiceStartState,
} from "../../core";
import { turnOnVoiceMode } from "./voice-mode-store";

/**
 * A conversation started by voice from a composer (Home's wave): one per
 * page — one microphone. The ear is the page-level `VoiceStartHost`'s, so it
 * outlives the composer, which the new conversation replaces; what becomes of
 * each turn it hears is the pure `voiceStart` reducer (core). Page state
 * only.
 */

/** The first turn, ready to launch: the words, and the turn as sent (with its note). */
export interface VoiceStartTurn {
  words: string;
  prompt: string;
}

/** What a launch came to; a failure is thrown. */
export type VoiceStartLaunched =
  | { kind: "started"; conversationId: string }
  /** Filed, not started (the run pill Off): there is no conversation to talk to. */
  | { kind: "not-started" };

/** The composer's launch: files the task with the turn as its first message, and opens it. */
export type VoiceStartLaunch = (
  turn: VoiceStartTurn,
) => Promise<VoiceStartLaunched>;

/** What the start's ear is doing, for the surfaces that draw it. */
export interface VoiceStartEar {
  session: SpeechSessionState;
  phase: ListenPhase;
  heard: string;
}

const IDLE_EAR: VoiceStartEar = {
  session: { kind: "idle" },
  phase: "quiet",
  heard: "",
};

// eslint-disable-next-line scoped-store/no-module-mutable-store -- one start per page: it holds the page's one microphone, and outlives the surface that pressed it (the composer the new conversation replaces), so it belongs to no surface
let state: VoiceStartState = VOICE_START_OFF;
let launcher: VoiceStartLaunch | null = null;
/** Starts made in this page: each one's id. */
let starts = 0;
// eslint-disable-next-line scoped-store/no-module-mutable-store -- the page-level start's ear (above): one per page
let ear: VoiceStartEar = IDLE_EAR;
/** Turns handed to a conversation, waiting for its takeover to send them. */
const handed = new Map<string, readonly string[]>();
/** When the first turn's voice ended (`performance.now()`), per conversation started: for its timings. */
const firstTurnEnded = new Map<string, number>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Feed the reducer one event. A hand-over or a close is done here; a launch
 * is returned for the host (it holds what the turn is sent with).
 */
export function dispatchVoiceStart(event: VoiceStartEvent): VoiceStartAction {
  const step = voiceStart(state, event);
  if (step.state !== state) {
    state = step.state;
    if (state.phase === "off") launcher = null;
    emit();
  }
  const action = step.action;
  if (action.kind === "hand-over") {
    clientLog(
      "voice-mode",
      `${action.conversationId} voice start handed over the microphone (${action.turns.length} turn(s) said meanwhile)`,
    );
    if (action.turns.length > 0) {
      handed.set(action.conversationId, action.turns);
      emit();
    }
  } else if (action.kind === "close" && action.dropped.length > 0) {
    clientLog(
      "voice-mode",
      `voice start ended before its hand-over: dropped ${action.dropped.length} turn(s): ${action.dropped.join(" | ")}`,
    );
  }
  return action;
}

/** The wave's press: start listening for the task's first words. */
export function startVoiceConversation(launch: VoiceStartLaunch): void {
  if (state.phase !== "off" && state.phase !== "failed") return;
  launcher = launch;
  starts += 1;
  dispatchVoiceStart({ kind: "start", start: starts });
}

/** Where the start is, read outside render. */
export function voiceStartState(): VoiceStartState {
  return state;
}

/** The launch the press registered (null with no start). */
export function voiceStartLauncher(): VoiceStartLaunch | null {
  return launcher;
}

export function publishVoiceStartEar(next: VoiceStartEar): void {
  if (
    next.session === ear.session &&
    next.phase === ear.phase &&
    next.heard === ear.heard
  )
    return;
  ear = next;
  emit();
}

/** The start's ear closed: nothing is heard. */
export function clearVoiceStartEar(): void {
  publishVoiceStartEar(IDLE_EAR);
}

/**
 * The launch of the first turn came back: the conversation exists — voice
 * mode turns on for it before its pane mounts (the takeover opens the voice
 * there, on the page's activation from the press) — or there is none.
 * `voiceEndedAt`: when the first turn's voice ended, for its timings.
 */
export function voiceStartLaunched(
  start: number,
  outcome: VoiceStartLaunched,
  voiceEndedAt: number,
): void {
  if (outcome.kind === "not-started") {
    clientLog("voice-mode", "voice start: the task was filed, not started");
    dispatchVoiceStart({ kind: "not-started", start });
    return;
  }
  const id = outcome.conversationId;
  dispatchVoiceStart({ kind: "launched", start, conversationId: id });
  // Only for the start still waiting on this launch: one ended meanwhile
  // (End while it filed) leaves the conversation as a typed one.
  if (state.phase !== "opened" || state.conversationId !== id) {
    clientLog(
      "voice-mode",
      `${id} voice start: launched after its start ended — voice mode stays off`,
    );
    return;
  }
  firstTurnEnded.set(id, voiceEndedAt);
  turnOnVoiceMode(id);
}

/** When the first turn of a conversation started by voice ended — read once. */
export function takeFirstTurnEnded(conversationId: string): number | null {
  const at = firstTurnEnded.get(conversationId);
  if (at === undefined) return null;
  firstTurnEnded.delete(conversationId);
  return at;
}

/** The turns handed to `conversationId`, taken (each is sent once). */
export function takeHandedTurns(conversationId: string): readonly string[] {
  const turns = handed.get(conversationId) ?? [];
  handed.delete(conversationId);
  return turns;
}

export function useVoiceStartState(): VoiceStartState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}

export function useVoiceStartEar(): VoiceStartEar {
  return useSyncExternalStore(
    subscribe,
    () => ear,
    () => ear,
  );
}

/** The start still holds the microphone for this conversation: its own ear waits. */
export function useVoiceStartHolds(conversationId: string): boolean {
  const read = useCallback(
    () => state.phase === "opened" && state.conversationId === conversationId,
    [conversationId],
  );
  return useSyncExternalStore(subscribe, read, read);
}

/** Whether turns wait for this conversation's takeover to send them. */
export function useHandedTurnsWaiting(conversationId: string): boolean {
  const read = useCallback(() => handed.has(conversationId), [conversationId]);
  return useSyncExternalStore(subscribe, read, read);
}

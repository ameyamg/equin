import { useCallback, useSyncExternalStore } from "react";
import type { SpeechSetup } from "@plugins/media/plugins/speech/web";

/**
 * Reading a message aloud on demand, between the transcript's row action and
 * the conversation's voice (the takeover holds the speak session, so a reply
 * of voice mode and a message played never talk over each other). Page state:
 * the takeover publishes, the row action reads and presses.
 */
export interface ReadAloudPlayer {
  /** The voice's setup: the press sets it up when it is absent. */
  setup: SpeechSetup;
  /** The text read (one text block of a message), or waiting for the voice to be set up. */
  playing: { messageId: string; text: string; waiting: boolean } | null;
  /** Read a message from its start — call it in the press. */
  play: (message: { messageId: string; text: string }) => void;
  stop: () => void;
}

/**
 * Per conversation, every takeover that published, oldest first: the same
 * conversation can be open twice (two panes, a resident tab). The newest
 * answers; one leaving takes only its own entry, so the other's stays.
 */
const players = new Map<string, { owner: symbol; player: ReadAloudPlayer }[]>();
const listeners = new Set<() => void>();

/** `owner`'s player for `conversationId` (null: it unmounted). */
export function publishReadAloudPlayer(
  conversationId: string,
  owner: symbol,
  player: ReadAloudPlayer | null,
): void {
  const entries = (players.get(conversationId) ?? []).filter(
    (e) => e.owner !== owner,
  );
  const at = players.get(conversationId)?.findIndex((e) => e.owner === owner);
  if (player !== null)
    entries.splice(at === undefined || at < 0 ? entries.length : at, 0, {
      owner,
      player,
    });
  if (entries.length === 0) players.delete(conversationId);
  else players.set(conversationId, entries);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The voice that reads this conversation's messages, or null where there is none. */
export function useReadAloudPlayer(
  conversationId: string,
): ReadAloudPlayer | null {
  const read = useCallback(
    () => players.get(conversationId)?.at(-1)?.player ?? null,
    [conversationId],
  );
  return useSyncExternalStore(subscribe, read, read);
}

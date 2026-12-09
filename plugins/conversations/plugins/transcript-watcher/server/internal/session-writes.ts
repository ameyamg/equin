import { basename, dirname, join, relative, sep } from "node:path";
import type { FileChangeEvent } from "@plugins/infra/plugins/file-watcher/server";

// "A session's transcript was written" as a broadcast, fed by the one projects-
// dir subscription (watcher.ts) BEFORE room dispatch — so a transcript nobody
// has a room for yet (a session id not yet recorded anywhere) still reaches a
// listener. The status reconciler is why: it may only adopt a session id once
// that id's transcript exists, and the CLI creates the file a moment AFTER the
// sessions-file write that woke it — so it waits for this.

/** The owning sessions a batch wrote: session id → its top-level session file. */
type Listener = (sessions: ReadonlyMap<string, string>) => void;
/** The written session transcripts: session id → its file. */
type SessionListener = (written: ReadonlyMap<string, string>) => void;

/** A written sub-agent transcript: its owning session and its file. */
export interface SubagentTranscriptWrite {
  sessionId: string;
  file: string;
}
/** The written sub-agent transcripts: agent id → where it was written. */
type SubagentListener = (
  written: ReadonlyMap<string, SubagentTranscriptWrite>,
) => void;

const listeners = new Set<SessionListener>();
const ownerListeners = new Set<Listener>();
const subagentListeners = new Set<SubagentListener>();

/** A top-level session transcript is `<projects>/<dir>/<uuid>.jsonl`. */
const SESSION_FILE_RE = /^([0-9a-f-]{36})\.jsonl$/;
const SESSION_ID_RE = /^[0-9a-f-]{36}$/;
/** A sub-agent transcript is `agent-<agent id>.jsonl`. */
const SUBAGENT_FILE_RE = /^agent-(.+)\.jsonl$/;

/**
 * The top-level session transcripts a batch created or appended to, by session
 * id — with the file, so a listener can see WHERE a session was written (the
 * status reconciler checks it is the projects dir it expected). Sub-agent files
 * sit deeper (`<dir>/<session>/subagents/…`) and are not sessions. Creates and
 * updates are both counted: FSEvents may coalesce a file's birth with its first
 * write into one `update`, and a listener filters by the ids it is waiting on
 * anyway.
 */
export function writtenSessions(
  events: readonly FileChangeEvent[],
  projectsDir: string,
): Map<string, string> {
  const written = new Map<string, string>();
  for (const event of events) {
    if (event.type === "delete") continue;
    if (dirname(dirname(event.path)) !== projectsDir) continue;
    const match = SESSION_FILE_RE.exec(basename(event.path));
    if (match) written.set(match[1]!, event.path);
  }
  return written;
}

/**
 * The sessions that OWN a transcript a batch created or appended to, each with
 * its top-level session file: the session itself for a `<dir>/<uuid>.jsonl`,
 * and the parent session for a sub-agent's
 * `<dir>/<uuid>/subagents/…/agent-<id>.jsonl` (workflow agents included, one
 * level deeper under `workflows/wf_<run>/`) — `<dir>/<uuid>.jsonl` either way,
 * whether or not it exists yet. Whose the session is (an equin conversation's,
 * or none) is the listener's question.
 */
export function writtenOwnerSessions(
  events: readonly FileChangeEvent[],
  projectsDir: string,
): Map<string, string> {
  const ids = new Map<string, string>();
  for (const event of events) {
    if (event.type === "delete") continue;
    const parts = relative(projectsDir, event.path).split(sep);
    if (parts[0] === "..") continue; // outside the projects dir
    if (parts.length === 2) {
      const match = SESSION_FILE_RE.exec(parts[1]!);
      if (match) ids.set(match[1]!, event.path);
    } else if (
      parts.length >= 4 &&
      parts[2] === "subagents" &&
      SESSION_ID_RE.test(parts[1]!) &&
      parts.at(-1)!.startsWith("agent-")
    ) {
      ids.set(parts[1]!, join(projectsDir, parts[0]!, `${parts[1]!}.jsonl`));
    }
  }
  return ids;
}

/**
 * The sub-agent transcripts a batch created or appended to, by agent id (the
 * `agent_id` Claude Code hands that sub-agent's hooks): each
 * `<dir>/<uuid>/subagents/…/agent-<id>.jsonl` (workflow agents included), with
 * its owning session id and its file.
 */
export function writtenSubagentTranscripts(
  events: readonly FileChangeEvent[],
  projectsDir: string,
): Map<string, SubagentTranscriptWrite> {
  const written = new Map<string, SubagentTranscriptWrite>();
  for (const event of events) {
    if (event.type === "delete") continue;
    const parts = relative(projectsDir, event.path).split(sep);
    if (parts[0] === "..") continue;
    const match = SUBAGENT_FILE_RE.exec(parts.at(-1)!);
    if (
      match &&
      parts.length >= 4 &&
      parts[2] === "subagents" &&
      SESSION_ID_RE.test(parts[1]!)
    ) {
      written.set(match[1]!, { sessionId: parts[1]!, file: event.path });
    }
  }
  return written;
}

/**
 * Hear about every session transcript written on this host, as the session
 * ids each watcher batch touched and the file each was written to
 * ({@link writtenSessions}). Called on the watcher's batch, so a listener must
 * be cheap (a map lookup) and must not throw. Returns the unsubscribe.
 */
export function onSessionTranscriptWritten(
  listener: SessionListener,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Hear about every write to a session's transcript OR to one of its sub-agents'
 * transcripts, as the OWNING sessions each watcher batch touched, each with its
 * session file ({@link writtenOwnerSessions}). Same contract as
 * {@link onSessionTranscriptWritten}: cheap, must not throw. Returns the
 * unsubscribe.
 */
export function onTranscriptWritten(listener: Listener): () => void {
  ownerListeners.add(listener);
  return () => ownerListeners.delete(listener);
}

/**
 * Hear about every sub-agent transcript written on this host, by agent id
 * ({@link writtenSubagentTranscripts}) — how a waiter on one sub-agent's
 * transcript (the compaction context's delivery check, after a sub-agent's
 * compaction) reads that file and not its parent's. Same contract as
 * {@link onSessionTranscriptWritten}: cheap, must not throw. Returns the
 * unsubscribe.
 */
export function onSubagentTranscriptWritten(
  listener: SubagentListener,
): () => void {
  subagentListeners.add(listener);
  return () => subagentListeners.delete(listener);
}

/** Fan a watcher batch out to the listeners. */
export function notifySessionTranscriptWrites(
  events: readonly FileChangeEvent[],
  projectsDir: string,
): void {
  if (listeners.size > 0) {
    const written = writtenSessions(events, projectsDir);
    if (written.size > 0) for (const listener of listeners) listener(written);
  }
  if (ownerListeners.size > 0) {
    const ids = writtenOwnerSessions(events, projectsDir);
    if (ids.size > 0) for (const listener of ownerListeners) listener(ids);
  }
  if (subagentListeners.size > 0) {
    const written = writtenSubagentTranscripts(events, projectsDir);
    if (written.size > 0) {
      for (const listener of subagentListeners) listener(written);
    }
  }
}

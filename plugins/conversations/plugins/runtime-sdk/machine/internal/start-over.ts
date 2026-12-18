// A session started over: launched fresh under the conversation's OWN session
// id (`start-over`, server/internal/launch-options.ts), never a new one — the
// conversation's row keeps naming one session, so a resume before the fresh
// start writes a line never finds a transcript the start-over left behind
// (conv-1797608609-5afjap: a rewind's; task-1797609981: a Stop's). A start-over
// needs that id's transcript off disk: Claude Code would otherwise append the
// new session to the lines nobody kept. This module is that precondition —
// moved aside by whoever knows the file holds nothing to keep, else refused —
// and the one case a resume becomes a start-over.

import { rename } from "node:fs/promises";
import { exists, readdir, stat } from "@plugins/packages/plugins/timed-fs/core";
import { claudeTranscriptPath } from "@plugins/infra/plugins/paths/server";
import { joinAppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import type { AgentLaunchIntent } from "../../core";
import { agentDir, agentOptionsPath } from "./paths";
import { readAgentOptions } from "./agent-process";

/**
 * Whether resuming `sessionId` would ask Claude Code for a session it never
 * wrote: the agent's previous launch started that very session fresh (no
 * `resume`, its `sessionId`), and its transcript is not on disk — the start
 * took no turn, so Claude Code wrote no line. Such a session is started over
 * under the same id instead: there is nothing in it to resume, and
 * `--resume` of it dies at initialize with "No conversation found with
 * session ID" (conv-1797608609-5afjap, 2026-12-18: a rewind to the first
 * message, then a close and a resume before the next message).
 *
 * Narrow on purpose: a transcript missing any other way (a resumed session's
 * file deleted or moved) still fails the resume loudly — it held a
 * conversation, and a fresh start would lose it without a word. The one other
 * absence that starts over is a transcript {@link setTranscriptAside} moved
 * ({@link setAsideHolds}).
 */
export function previousLaunchStartedFresh(
  previous: Pick<AgentLaunchIntent, "resume" | "fork" | "sessionId"> | null,
  sessionId: string,
): boolean {
  return (
    previous !== null &&
    previous.resume === null &&
    !previous.fork &&
    previous.sessionId === sessionId
  );
}

/** The set-aside copy's file name prefix, by session. */
function setAsidePrefix(sessionId: string): string {
  return `taken-back.${sessionId}.`;
}

/**
 * Whether the agent directory's entries hold a copy {@link setTranscriptAside}
 * moved out of `sessionId`'s place since the agent's last launch.json was
 * written (`launchedAtMs`, null: none) — the durable record that the session is
 * to start over, written by the move itself. It answers when the start-over's
 * launch failed before writing launch.json (which then still names the launch
 * before it, a resume perhaps): the next start starts the session over too,
 * never resumes the file the move took away. A copy older than the last launch
 * says nothing: that launch already started the session over, and a
 * transcript missing after it is any other missing one — the resume fails
 * loudly.
 */
export function setAsideHolds(
  entries: readonly string[],
  sessionId: string,
  launchedAtMs: number | null,
): boolean {
  const prefix = setAsidePrefix(sessionId);
  return entries.some((name) => {
    if (!name.startsWith(prefix)) return false;
    const movedAt = Number(name.slice(prefix.length, -".jsonl".length));
    if (!Number.isFinite(movedAt))
      throw new Error(`set-aside transcript ${name}: no move time in its name`);
    return launchedAtMs === null || movedAt > launchedAtMs;
  });
}

/**
 * Whether `sessionId` is to start over rather than resume: its transcript is
 * not on disk, and either the agent's previous launch started it fresh
 * ({@link previousLaunchStartedFresh}) or its transcript was set aside
 * ({@link setAsideHolds}).
 */
export async function isUnwrittenFreshSession(
  conversationId: string,
  cwd: string,
  sessionId: string,
): Promise<boolean> {
  if (await exists(claudeTranscriptPath(cwd, sessionId))) return false;
  const dir = agentDir(conversationId);
  const hasOptions = await exists(agentOptionsPath(conversationId));
  const launchedAtMs = hasOptions
    ? (await stat(agentOptionsPath(conversationId))).mtimeMs
    : null;
  if (
    (await exists(dir)) &&
    setAsideHolds(await readdir(dir), sessionId, launchedAtMs)
  )
    return true;
  const previous = hasOptions ? await readAgentOptions(conversationId) : null;
  return previousLaunchStartedFresh(previous, sessionId);
}

/**
 * Moves session `sessionId`'s transcript out of Claude Code's way so the session
 * can start over under its id — for a caller that knows it holds nothing to
 * keep (a Stop taking back the session's first turn). Kept, not deleted, in the
 * agent's own directory (reclaimed with it): the turn the user took back stays
 * readable while the conversation lives — and the copy is the record that
 * the session starts over ({@link setAsideHolds}). Moved while the CLI still
 * runs is fine, as a rewind's move: it holds the file open, so what it appends
 * on its way down follows the moved file. Same volume as `~/.claude` (a
 * cross-device rename throws before anything moved).
 */
export async function setTranscriptAside(
  conversationId: string,
  cwd: string,
  sessionId: string,
): Promise<void> {
  await rename(
    claudeTranscriptPath(cwd, sessionId),
    joinAppPath(
      agentDir(conversationId),
      `${setAsidePrefix(sessionId)}${String(Date.now())}.jsonl`,
    ),
  );
}

/**
 * Refuses a start-over of `sessionId` while its transcript is on disk — for a
 * caller that expects it gone (a rewind moved it; an unwritten session never
 * had one). No flaw: Claude Code owns the file, and a process stopped after
 * the move could still write one back; starting over would append to it.
 */
export async function assertTranscriptGone(
  conversationId: string,
  cwd: string,
  sessionId: string,
): Promise<void> {
  const path = claudeTranscriptPath(cwd, sessionId);
  if (await exists(path))
    throw new Error(
      `SDK agent ${conversationId}: cannot start session ${sessionId} over — its transcript is on disk (${path})`,
    );
}

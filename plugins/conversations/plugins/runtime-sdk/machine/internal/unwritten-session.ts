import { exists } from "@plugins/packages/plugins/timed-fs/core";
import { claudeTranscriptPath } from "@plugins/infra/plugins/paths/server";
import type { AgentLaunchIntent } from "../../core";
import { agentOptionsPath } from "./paths";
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
 * conversation, and a fresh start would lose it without a word.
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

/** {@link previousLaunchStartedFresh}, with the transcript checked on disk. */
export async function isUnwrittenFreshSession(
  conversationId: string,
  cwd: string,
  sessionId: string,
): Promise<boolean> {
  if (await exists(claudeTranscriptPath(cwd, sessionId))) return false;
  const previous = (await exists(agentOptionsPath(conversationId)))
    ? await readAgentOptions(conversationId)
    : null;
  return previousLaunchStartedFresh(previous, sessionId);
}

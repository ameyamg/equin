import { db } from "@plugins/database/server";
import { MAIN_WRITE_GRANT_HEADER } from "@plugins/infra/plugins/endpoints/core";
import {
  deliverEventTurn,
  latestAgentConversation,
} from "@plugins/tasks/plugins/orchestration/plugins/message/server";
import type { GrantRecord } from "../../server";

/** A line about a grant typed into the agent that asked, or why it could not be. */
export type Told =
  { kind: "delivered" } | { kind: "not-delivered"; message: string };

/**
 * Type `text` into the conversation that asked for `grant` — only when it is
 * still its task's agent (the conversation an event turn reaches): a token
 * goes to the conversation it was granted to, never to a successor.
 */
export async function tellAgent(
  grant: GrantRecord,
  text: string,
): Promise<Told> {
  const latest = await latestAgentConversation(db, grant.taskId);
  if (latest?.id !== grant.conversationId)
    return {
      kind: "not-delivered",
      message: `${grant.conversationId} is no longer its task's agent: nobody to hand the window to.`,
    };
  const out = await deliverEventTurn(
    grant.taskId,
    { userText: {}, text: () => text },
    { ifClosed: "leave" },
  );
  switch (out.kind) {
    case "delivered":
      return out.conversationId === grant.conversationId
        ? { kind: "delivered" }
        : {
            kind: "not-delivered",
            message: `the turn reached ${out.conversationId}, not ${grant.conversationId}`,
          };
    case "finished":
      return {
        kind: "not-delivered",
        message: `${grant.conversationId} has closed.`,
      };
    case "no-agent":
      return {
        kind: "not-delivered",
        message: "its task has no agent any more.",
      };
    case "resume-blocked":
      return { kind: "not-delivered", message: out.message };
  }
}

export function openedText(
  grant: GrantRecord,
  token: string,
  expiresAt: Date,
): string {
  return `<main-write-window grant="${grant.id}" state="open" until="${expiresAt.toISOString()}">
The user approved your request to change main (${grant.reason}).
Send this header on each write to main until ${expiresAt.toISOString()}:
  ${MAIN_WRITE_GRANT_HEADER}: ${token}
Every write is listed to the user. Call release_main_write the moment you are done.
</main-write-window>`;
}

export function deniedText(grant: GrantRecord): string {
  return `<main-write-window grant="${grant.id}" state="denied">
The user denied your request to change main.${grant.denyNote ? `\nTheir note: ${grant.denyNote}` : ""}
Do not write to main. Carry on without it, or ask the user how they want it done.
</main-write-window>`;
}

export function closedByUserText(grant: GrantRecord): string {
  return `<main-write-window grant="${grant.id}" state="closed">
The user closed your window to main: its token no longer writes there.
</main-write-window>`;
}

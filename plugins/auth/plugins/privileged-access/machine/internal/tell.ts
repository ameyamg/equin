import { db } from "@plugins/database/server";
import { MAIN_WRITE_GRANT_HEADER } from "@plugins/infra/plugins/endpoints/core";
import {
  deliverEventTurn,
  latestAgentConversation,
} from "@plugins/tasks/plugins/orchestration/plugins/message/server";
import type { GrantRecord, OpenedWindow } from "../../server";
import { boxWindowPlace, grantForStatement } from "../../core";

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

/** The tag a grant's lines to its agent are wrapped in. */
function tag(grant: GrantRecord): string {
  switch (grant.kind) {
    case "box.window":
      return "box-window";
    case "account.write":
      return "account-write-window";
    case "main.write":
      return "main-write-window";
  }
}

/** What the grant unlocks, in words ("your request for …"). */
function unlocks(grant: GrantRecord): string {
  const scoped = grantForStatement(grant);
  switch (scoped.kind) {
    case "box.window":
      return scoped.site === null
        ? `a root window on ${boxWindowPlace(grant)}`
        : `a window on ${scoped.site}'s box`;
    case "account.write":
      return `live writes to your ${scoped.providerId} account from your worktree`;
    case "main.write":
      return "changing main";
  }
}

export function openedText(grant: GrantRecord, opened: OpenedWindow): string {
  const until = opened.expiresAt.toISOString();
  const scoped = grantForStatement(grant);
  if (scoped.kind === "box.window") {
    const { tier, site } = scoped;
    if (site === null) {
      const server = boxWindowPlace(grant);
      // The id in what a shell or a parser reads (a registry name may hold a
      // space or a quote); the name in the sentences.
      return `<box-window grant="${grant.id}" state="open" server="${scoped.server}" tier="${tier}" until="${until}">
The user approved your root window on ${server} (${grant.reason}).
Run commands in it until ${until}:
  ./equin box run --tier ${tier} --server ${scoped.server} '<command>'
Tier 3 runs as root: no TTY, 600 s per command. The machine verifies the window itself and records every command.
Call release_box_window the moment you are done.
</box-window>`;
    }
    return `<box-window grant="${grant.id}" state="open" site="${site}" tier="${tier}" until="${until}">
The user approved your window on ${site}'s box (${grant.reason}).
Run commands in it until ${until}:
  ./equin box run --tier ${tier} --site ${site} '<command>'${
    tier === 2
      ? `
  ./equin box sql --tier 2 --site ${site} '<sql>'   # as the site's own database role: writes land`
      : ""
  }
${tier === 2 ? "Tier 2 runs as equin-site-<site>: `sudo -u svc-<site> …` for the site's files, `sudo systemctl restart|stop|start equin@<site>` for its unit." : "Tier 3 runs as root."} The box verifies the window itself and records every command.
Call release_box_window the moment you are done.
</box-window>`;
  }
  if (scoped.kind === "account.write")
    return `<account-write-window grant="${grant.id}" state="open" account="${scoped.providerId}" checkout="${scoped.checkout}" until="${until}">
The user approved live writes to their real ${scoped.providerId} account from your worktree (${grant.reason}).
Until ${until}, EVERY write your worktree's app makes to that account goes through for real — yours and its background jobs' alike; nothing to send. Each is logged to the user, and the app shows a banner. Do only what you asked for.
Call release_account_write the moment you are done.
</account-write-window>`;
  if (opened.kind !== "main.write")
    throw new Error(
      `openedText: main.write grant ${grant.id} opened without its token`,
    );
  return `<main-write-window grant="${grant.id}" state="open" until="${until}">
The user approved your request to change main (${grant.reason}).
Send this header on each write to main until ${until}:
  ${MAIN_WRITE_GRANT_HEADER}: ${opened.token}
Every write is listed to the user. Call release_main_write the moment you are done.
</main-write-window>`;
}

export function deniedText(grant: GrantRecord): string {
  return `<${tag(grant)} grant="${grant.id}" state="denied">
The user denied your request for ${unlocks(grant)}.${grant.denyNote ? `\nTheir note: ${grant.denyNote}` : ""}
Do not work around it. Carry on without it, or ask the user how they want it done.
</${tag(grant)}>`;
}

export function closedByUserText(grant: GrantRecord): string {
  const scoped = grantForStatement(grant);
  const what =
    scoped.kind === "box.window"
      ? `your ${scoped.site === null ? `root window on ${boxWindowPlace(grant)}` : `window on ${scoped.site}'s box`}: it runs no more commands`
      : scoped.kind === "account.write"
        ? `your live writes to their ${scoped.providerId} account: your worktree only reads it again`
        : "your window to main: its token no longer writes there";
  return `<${tag(grant)} grant="${grant.id}" state="closed">
The user closed ${what}.
</${tag(grant)}>`;
}

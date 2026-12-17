import {
  threadIdKind,
  type ThreadId,
} from "@plugins/apps/plugins/mail/plugins/provider/core";

// The one place Gmail's thread ids cross into the app's: every thread id the
// API answers is wrapped here, every one sent back unwrapped here.

const PREFIX = `${threadIdKind.prefix}-`;

/** Gmail's thread id as the app's `thread-<id>`; throws if Gmail's grammar ever changes. */
export function threadOfGmail(gmailThreadId: string): ThreadId {
  return threadIdKind.parse(`${PREFIX}${gmailThreadId}`);
}

/** The Gmail thread id a `thread-<id>` names, for a call to Gmail's API. */
export function gmailThreadOf(id: ThreadId): string {
  if (!threadIdKind.is(id) || !id.startsWith(PREFIX)) {
    throw new Error(`[mail/gmail] ${JSON.stringify(id)} is not a thread id`);
  }
  return id.slice(PREFIX.length);
}

/**
 * The thread in Gmail's own web app, in the account `address` names
 * (`authuser`, so a browser signed in to several Google accounts opens the
 * right one). `#all/<id>` opens the thread whichever label it is under.
 */
export function gmailThreadUrl(id: ThreadId, address: string): string {
  return `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(address)}#all/${gmailThreadOf(id)}`;
}

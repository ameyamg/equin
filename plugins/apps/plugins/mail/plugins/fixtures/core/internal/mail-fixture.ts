import type { MessageListHeaders } from "@plugins/apps/plugins/mail/plugins/provider/core";
import type {
  MailBundleId,
  MailFactLink,
  MailGivenFact,
  MailGivenJourney,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

// A mailbox, in Mail's own terms: the account, its labels and its threads of
// messages. Every id is the caller's; times are relative to the writer's now.

export interface MailFixtureParticipant {
  name?: string;
  address: string;
}

export interface MailFixtureAttachment {
  filename: string;
  mimeType: string;
  /** Bytes inline (small text), or a path relative to the demo's data/ folder read by the seed. */
  source: { bytes: Uint8Array } | { dataPath: string };
  /** Set for an inline image an html body references as cid:<contentId>. */
  contentId?: string;
}

export interface MailFixtureMessage {
  /** The message's id (a demo's carries "demo"). */
  id: string;
  /** When it arrived / was sent, relative to the seed's now. */
  ago: { days?: number; hours?: number; minutes?: number };
  from: MailFixtureParticipant;
  to: MailFixtureParticipant[];
  cc?: MailFixtureParticipant[];
  /** Its `Sender` header (a list or sending service sending for `from`); absent: none. */
  sender?: MailFixtureParticipant;
  /** The domains that signed it (DKIM), first as listed; absent: none. */
  signedBy?: string[];
  subject: string;
  text?: string;
  html?: string;
  /**
   * Role names ("inbox" | "sent" | "drafts" | "trash" | "spam" | "important")
   * or label paths ("Travel/Lisbon"). Absent: ["inbox"]; `[]` is archived.
   */
  mailboxes?: string[];
  unread?: boolean;
  starred?: boolean;
  draft?: boolean;
  attachments?: MailFixtureAttachment[];
  /** Its mailing-list headers (a newsletter's `List-Id`, `List-Unsubscribe`); absent: none. */
  list?: Partial<MessageListHeaders>;
  /**
   * How Mail sorts it, given with the mail (`mail/sorting`'s given sorts) —
   * for a host with no model to ask (the website's demo). Absent: sorted
   * as any mail is (stage 1, then the model where there is one).
   */
  sort?: MailFixtureSort;
}

/**
 * A received message's sort: its bundle, whether it needs the user, the one
 * fact it carries — its times as days after the MESSAGE's own day
 * (`MailGivenFact`), so they move with it — and its card's links.
 */
export interface MailFixtureSort {
  bundle: MailBundleId;
  needsYou: boolean;
  fact?: MailGivenFact;
  links?: MailFactLink[];
  /**
   * The journey of the user's own it is about — a destination and its days
   * after the message's own day (`MailGivenJourney`) — what joins it to a
   * trip.
   */
  journey?: MailGivenJourney;
}

/** One conversation, its messages oldest first. */
export interface MailFixtureThread {
  id: string;
  messages: MailFixtureMessage[];
}

/** A label at a `/`-separated path; its colour a background of the provider's palette. */
export interface MailFixtureLabel {
  path: string;
  color?: string;
  /** Whether it acts as a bundle in the Inbox (`mail-bundles`); absent: the setting's default (it does). */
  bundle?: boolean;
}

export interface MailFixture {
  account: { address: string; displayName: string; signature?: string };
  labels: MailFixtureLabel[];
  threads: MailFixtureThread[];
}

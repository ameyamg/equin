import type { GmailHistoryRecord } from "@plugins/integrations/plugins/gmail/plugins/api/core";
import {
  messageId,
  threadVersion,
  type MailMessageRelabel,
  type MailThreadRelabel,
  type ThreadId,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import { FLAG_LABELS, mailboxesOfLabels } from "./labels";
import { threadOfGmail } from "../../core";

/** The label whose change makes a message a draft or not: never a relabel (the summary's date and draft facts move with it). */
const DRAFT_LABEL = "DRAFT";

/**
 * What a run of history records (oldest first) changed, as the contract
 * says it: threads to re-read, and threads whose messages only moved labels
 * — each changed message's labels as the LAST record naming it gives them
 * (`message.labelIds` of a labelsAdded / labelsRemoved entry: the message's
 * labels after that change; measured on the real account 2026-12-02,
 * `integrations/gmail/api/scripts/history-labels-probe.ts`: 207 of 207
 * entries carried them, and the last record's equalled the message's labels
 * read after, 8 of 8).
 *
 * Only the typed arrays count. A record naming messages in `messages` alone
 * (333 of 500 records on the real account, 152 threads) changed nothing a
 * summary holds: a message's headers never change, and its labels and
 * existence are what the typed arrays say — Google's own advice is to read
 * those, not `messages`. Before, each such thread was re-read (40 units).
 * Of those records' 195 messages, 191 had a typed change elsewhere in the
 * same page (the one that counts), and none of 30 sampled was a draft.
 */
export class HistoryChanges {
  private readonly reread = new Set<ThreadId>();
  private readonly relabels = new Map<
    ThreadId,
    { version: string; messages: Map<string, readonly string[]> }
  >();

  add(rec: GmailHistoryRecord): void {
    for (const list of [rec.messagesAdded, rec.messagesDeleted])
      for (const c of list ?? [])
        this.reread.add(threadOfGmail(c.message.threadId));
    for (const list of [rec.labelsAdded, rec.labelsRemoved]) {
      for (const c of list ?? []) {
        const thread = threadOfGmail(c.message.threadId);
        if (c.labelIds.includes(DRAFT_LABEL)) {
          this.reread.add(thread);
          continue;
        }
        let r = this.relabels.get(thread);
        if (r === undefined) {
          r = { version: rec.id, messages: new Map() };
          this.relabels.set(thread, r);
        }
        r.version = rec.id;
        // Google omits an empty list: a message with no label left.
        r.messages.set(c.message.id, c.message.labelIds ?? []);
      }
    }
  }

  /** Whether any typed change was read (mailbox counts can move only with one). */
  get any(): boolean {
    return this.reread.size > 0 || this.relabels.size > 0;
  }

  threads(): ThreadId[] {
    return [...this.reread];
  }

  relabeled(): MailThreadRelabel[] {
    const out: MailThreadRelabel[] = [];
    for (const [thread, r] of this.relabels) {
      if (this.reread.has(thread)) continue;
      out.push({
        thread,
        version: threadVersion(r.version),
        messages: [...r.messages].map(([id, labels]): MailMessageRelabel => ({
          id: messageId(id),
          mailboxes: mailboxesOfLabels(labels),
          unread: labels.includes(FLAG_LABELS.unread),
          starred: labels.includes(FLAG_LABELS.starred),
        })),
      });
    }
    return out;
  }
}

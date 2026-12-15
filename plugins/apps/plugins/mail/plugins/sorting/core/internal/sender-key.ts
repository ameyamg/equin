import type { MessageFacts } from "@plugins/apps/plugins/mail/plugins/provider/core";

// Who a message is from, as sorting keys it, and the fact kinds a sort may
// carry. Every bundle is the model's (stage 2): no sender rule, memo or
// "Always for this sender" decides one (the user's call, 2026-12-15).

/** The fact kinds a message may carry (the design's §4 `Fact` union; extracted by stage 2). */
export const MAIL_FACT_KINDS = [
  "code",
  "bill",
  "renewal",
  "deadline",
  "event",
  "booking",
  "offer",
  "delivery",
  "receipt",
  "pr",
  "alert",
] as const;
export type MailFactKind = (typeof MAIL_FACT_KINDS)[number];

/**
 * A `List-Id` header's id: the part in angle brackets (RFC 2919), else the
 * whole value, lower-cased (null: no header, or nothing in it).
 */
export function listIdOf(header: string | null): string | null {
  if (header === null) return null;
  const m = /<([^>]+)>/.exec(header);
  const id = (m ? m[1]! : header).trim().toLowerCase();
  return id === "" ? null : id;
}

/**
 * Who a message is from, as sorting keys it (a correction, a trusted
 * delivery sender): its list (`list:<id>`) when it carries a
 * `List-Id` — one newsletter, whatever address it is sent from — else its
 * sender's address (`from:<address>`). Null: neither is known.
 */
export function senderKeyOf(
  m: Pick<MessageFacts, "from" | "list">,
): string | null {
  const list = listIdOf(m.list.listId);
  if (list !== null) return `list:${list}`;
  if (m.from === null) return null;
  return `from:${m.from.address.toLowerCase()}`;
}

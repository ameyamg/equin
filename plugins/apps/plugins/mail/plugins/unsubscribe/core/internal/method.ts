import type { MessageListHeaders } from "@plugins/apps/plugins/mail/plugins/provider/core";

// How a sender can be left, read from its message's `List-Unsubscribe`
// (RFC 2369) and `List-Unsubscribe-Post` (RFC 8058) headers. Pure: the
// server re-reads it from the message when the request is made, and the
// row shows what it will do.

/** How an unsubscribe is made: one POST (RFC 8058), a mail, or the sender's own page. */
export const MAIL_UNSUBSCRIBE_VIAS = ["one-click", "mailto", "link"] as const;
export type MailUnsubscribeVia = (typeof MAIL_UNSUBSCRIBE_VIAS)[number];

/**
 * What one message offers, best first:
 *
 * - `one-click`: an `https:` URI with `List-Unsubscribe-Post:
 *   List-Unsubscribe=One-Click` — the server POSTs `List-Unsubscribe=One-Click`
 *   to it, nothing to see;
 * - `mailto`: an unsubscribe mail, sent from the account (its subject and body
 *   the URI's own, else "unsubscribe");
 * - `link`: an `http(s):` page only — not one-click: the user opens it.
 */
export type MailUnsubscribeMethod =
  | { via: "one-click"; url: string }
  | { via: "mailto"; to: string; subject: string; body: string; uri: string }
  | { via: "link"; url: string };

/** The URIs a `List-Unsubscribe` header lists, in its order (`<…>` each; a bare one tolerated). */
export function listUnsubscribeUris(header: string): string[] {
  const bracketed = [...header.matchAll(/<\s*([^>]*?)\s*>/g)].map((m) => m[1]!);
  const uris =
    bracketed.length > 0 ? bracketed : header.split(",").map((s) => s.trim());
  return uris.filter((u) => u !== "");
}

function urlOf(uri: string): URL | null {
  try {
    return new URL(uri);
  } catch (err) {
    if (err instanceof TypeError) return null;
    throw err;
  }
}

const ADDRESS = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

function decode(s: string): string | null {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch (err) {
    if (err instanceof URIError) return null;
    throw err;
  }
}

/** A `mailto:` URI (RFC 6068) as the mail to send, or null when it names no one address. */
export function parseMailto(
  uri: string,
): Extract<MailUnsubscribeMethod, { via: "mailto" }> | null {
  if (!/^mailto:/i.test(uri)) return null;
  const rest = uri.slice("mailto:".length);
  const q = rest.indexOf("?");
  const toPart = decode(q === -1 ? rest : rest.slice(0, q));
  if (toPart === null) return null;
  const fields = new Map<string, string>();
  if (q !== -1) {
    for (const pair of rest.slice(q + 1).split("&")) {
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const value = decode(pair.slice(eq + 1));
      if (value !== null) fields.set(pair.slice(0, eq).toLowerCase(), value);
    }
  }
  // One recipient: an unsubscribe mail is never a broadcast.
  const to = (toPart || fields.get("to") || "").trim();
  if (!ADDRESS.test(to)) return null;
  const subject = fields.get("subject")?.trim() || "unsubscribe";
  const body = fields.get("body")?.trim() || "unsubscribe";
  return { via: "mailto", to, subject, body, uri };
}

/** Whether `List-Unsubscribe-Post` asks for RFC 8058's one-click POST. */
export function isOneClickPost(post: string | null): boolean {
  return post !== null && /^\s*List-Unsubscribe=One-Click\s*$/i.test(post);
}

/**
 * Every way the message's sender can be left, best first: the one-click POST,
 * then each unsubscribe mail, then their page (the one-click URI is a page
 * too: a sender whose POST is refused is left there, by the user).
 */
export function unsubscribeMethods(
  list: Pick<MessageListHeaders, "unsubscribe" | "unsubscribePost">,
): MailUnsubscribeMethod[] {
  if (list.unsubscribe === null) return [];
  const uris = listUnsubscribeUris(list.unsubscribe);
  const out: MailUnsubscribeMethod[] = [];
  const https = uris.find((u) => urlOf(u)?.protocol === "https:");
  if (https !== undefined && isOneClickPost(list.unsubscribePost))
    out.push({ via: "one-click", url: https });
  for (const u of uris) {
    const mail = parseMailto(u);
    if (mail !== null) out.push(mail);
  }
  const page = uris.find((u) => {
    const p = urlOf(u)?.protocol;
    return p === "https:" || p === "http:";
  });
  if (page !== undefined) out.push({ via: "link", url: page });
  return out;
}

/** How the message's sender is best left, or null when it offers no usable way. */
export function unsubscribeMethod(
  list: Pick<MessageListHeaders, "unsubscribe" | "unsubscribePost">,
): MailUnsubscribeMethod | null {
  return unsubscribeMethods(list)[0] ?? null;
}

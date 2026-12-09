import type { MailCorrespondent } from "@plugins/apps/plugins/mail/plugins/cache/core";
import type { MailContact } from "@plugins/apps/plugins/mail/plugins/avatars/core";

/** One person a recipient field offers while typing. */
export type Suggestion = { address: string; name: string | null };

/** The most suggestions the list shows. */
export const SUGGESTIONS_MAX = 8;

/**
 * The order suggestions are offered in: the people the account wrote to in
 * the cached mail, then the Google contacts (saved ones first, as served),
 * then the rest of the cached mail's people — each address once (case
 * aside), the ones the draft already holds (`taken`, lowercased) left out.
 */
export function mergeSuggestions(
  correspondents: readonly MailCorrespondent[],
  contacts: readonly MailContact[],
  taken: ReadonlySet<string>,
): Suggestion[] {
  const seen = new Set(taken);
  const out: Suggestion[] = [];
  const add = (p: Suggestion) => {
    const a = p.address.toLowerCase();
    if (seen.has(a) || out.length >= SUGGESTIONS_MAX) return;
    seen.add(a);
    out.push({ address: p.address, name: p.name });
  };
  for (const p of correspondents) if (p.written > 0) add(p);
  for (const p of contacts) add(p);
  for (const p of correspondents) if (p.written === 0) add(p);
  return out;
}

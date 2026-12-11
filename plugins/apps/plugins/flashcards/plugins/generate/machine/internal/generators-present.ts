import {
  cardKindOf,
  FlashcardsServer,
} from "@plugins/apps/plugins/flashcards/plugins/decks/server";

/**
 * Every kind whose core declares `generates` (the page offers "10 more")
 * has a writer with `generate` on this host. Run where generating runs (this
 * `machine/` half): a browser host has no writers and no generating, so the
 * pairing can only be asked here.
 * No flaw: the kind's core (read by the page) and its writer (a model call on
 * the computer) are two runtimes' contributions.
 */
export function assertGeneratorsPresent(): void {
  const missing = FlashcardsServer.CardKind.getContributions()
    .filter((k) => k.kind.generates !== undefined)
    .filter((k) => cardKindOf(k.kind.id)?.generate === undefined)
    .map((k) => k.kind.id);
  if (missing.length > 0)
    throw new Error(
      `flashcards: card kind(s) ${missing.join(", ")} declare \`generates\` but no CardKindWriter here gives them \`generate\` — "10 more" would fail on every press`,
    );
}

import { defineIconFamily } from "@plugins/ui/plugins/icons/core";

/**
 * The Flashcards app's icon family, drawn from the app's mockup
 * (`proto-1796941087-qzib19`): line glyphs in a 24-unit box at a 2.2 stroke
 * with round caps and joins. Every body is the mockup's path verbatim (its
 * constant noted where the glyph is named differently here).
 *
 * `symbols` restyles the Material names the app writes, so in a scope whose
 * `iconFamily` is `flashcards` (the Flashcards theme) `symbol("tune")` draws
 * the mockup's sliders. A name it does not map falls back to Lucide, the
 * nearest line family.
 */
export const flashcardsIcons = defineIconFamily({
  id: "flashcards",
  label: "Flashcards",
  coverage: "fallback",
  fallback: "lucide",
  stroke: 2.2,
  glyphs: {
    // Mock `SLIDERS`: the round's settings.
    sliders: {
      body: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.3"/><circle cx="9" cy="17" r="2.3"/>',
    },
    // Mock `BUBBLE`: ask about a card.
    bubble: {
      body: '<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4A8 8 0 1 1 20 12z"/>',
    },
    // Mock `PLAY`: a filled triangle with rounded corners.
    play: {
      body: '<path d="M6 3.5v17a1 1 0 0 0 1.5.86l14-8.5a1 1 0 0 0 0-1.72l-14-8.5A1 1 0 0 0 6 3.5z" fill="currentColor" stroke="none"/>',
    },
    // Mock `SPK`.
    speaker: {
      body: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>',
    },
    // Mock `CHEV`.
    chevron: { body: '<path d="M9 6l6 6-6 6"/>' },
    close: { body: '<path d="M6 6l12 12M18 6 6 18"/>' },
    check: { body: '<path d="M5 12.5l4.5 4.5L19 7.5"/>' },
    // Mock `SEND`.
    send: { body: '<path d="M12 19V5M6 11l6-6 6 6"/>' },
    eye: {
      body: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    },
    // Mock `PLUS`: save the selection as a preset.
    plus: { body: '<path d="M12 5v14M5 12h14"/>' },
    // Mock `SPARK`: write more cards.
    spark: {
      body: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    },
  },
  symbols: {
    tune: "sliders",
    "chat-bubble": "bubble",
    "play-arrow": "play",
    "volume-up": "speaker",
    "chevron-right": "chevron",
    close: "close",
    check: "check",
    "arrow-upward": "send",
    visibility: "eye",
    "auto-awesome": "spark",
    add: "plus",
  },
});

/** A glyph name of {@link flashcardsIcons}. */
export type FlashcardsGlyph = keyof typeof flashcardsIcons.glyphs;

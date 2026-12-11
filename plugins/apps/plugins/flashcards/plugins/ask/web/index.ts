import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { IdKinds } from "@plugins/ids/web";
import { askMessageIdKind } from "../core";

export { AskButton } from "./components/ask-button";
export { AskThread, type AskCard } from "./components/ask-thread";
export type { Turn } from "./internal/reads";

export default {
  description:
    "Ask an agent about a card, web half: AskButton — the faint chat bubble in a revealed card's corner (an accent dot when the card was asked about on an earlier turn) — and AskThread, the thread the round's side pane holds: the card's glyph and name, a strip with the card and how the user last answered it, earlier threads folded (open in place), this turn's messages (the agent's replies as paragraphs, bullets and the kind's own rows, three dots while one is written, a failure said with Retry), suggestions fitted to the card by its kind (four, two after a reply, never one asked already; one ending in … fills the field) and the field (/ focuses it, Esc leaves it). Where asking is unavailable (a host without the computer: the website's demo) the bubble, the field and Retry are drawn disabled with the reason.",
  contributions: [IdKinds.Kind({ kind: askMessageIdKind })],
} satisfies PluginDefinition;

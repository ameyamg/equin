import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Flashcards } from "@plugins/apps/plugins/flashcards/plugins/decks/web";
import { qaKind } from "../core";
import { QaCardChip, QaFace } from "./components/qa-face";

export default {
  description:
    "The question & answer card kind, web half: the question alone on the card; on reveal, the figure (an allow-listed inline SVG coloured by the theme) above the answer (a line or bullets, bold and line breaks drawn from parsed runs, never as HTML), then Explain (plain words) and Details (expert notes and related terms), folded, one open at a time. No face picker: the kind asks one way.",
  contributions: [
    Flashcards.CardKind({
      match: qaKind.id,
      kind: qaKind,
      component: QaFace,
      CardChip: QaCardChip,
    }),
  ],
} satisfies PluginDefinition;

import { z } from "zod";
import { defineCardKind } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { PROPER_NAME_RE } from "./sitelen-pona";

/** The most meanings one card lists. */
export const MEANINGS_MAX = 12;

/**
 * Toki Pona text: words of latin letters separated by single spaces — one
 * word, a phrase or a sentence. A capitalised word is a proper name (drawn in
 * a cartouche; its letters are Toki Pona's fourteen). Commas and a closing `.`, `!`, `?` or `:` are kept.
 */
const TOKI_RE = /^[A-Za-z]+(,? [A-Za-z]+)*[.!?:]?$/;

const normalize = (s: string) => s.trim().replace(/\s+/g, " ");

export const TokiPonaPayloadSchema = z.object({
  toki: z
    .string()
    .transform(normalize)
    .pipe(
      z
        .string()
        .min(1)
        .max(300)
        .regex(
          TOKI_RE,
          "toki pona text: latin words separated by spaces (a sentence may end with . ! ? :)",
        )
        .refine(
          (t) =>
            t
              .split(" ")
              .every(
                (w) =>
                  w === w.toLowerCase() ||
                  PROPER_NAME_RE.test(
                    w.replace(/[.!?:]$/, "").replace(/,$/, ""),
                  ),
              ),
          "lowercase words; only a proper name starts with a capital, and holds only Toki Pona's letters (a e i o u j k l m n p s t w)",
        ),
    ),
  meanings: cappedList(
    z.string().transform(normalize).pipe(z.string().min(1).max(200)),
    { max: MEANINGS_MAX },
  )
    .min(1, "at least one meaning")
    .refine((m) => new Set(m).size === m.length, "a meaning is listed twice"),
});
export type TokiPonaPayload = z.infer<typeof TokiPonaPayloadSchema>;

/** What the server renders when a card is written: its sitelen sitelen picture. */
export const TokiPonaDerivedSchema = z.object({
  /** The renderer's SVG with its global `<style>` removed (the page colours it). */
  sitelenSitelenSvg: z.string().min(1),
});
export type TokiPonaDerived = z.infer<typeof TokiPonaDerivedSchema>;

/** The kind's faces. */
export const TOKI_FACES = {
  english: "english",
  sitelenPona: "sitelen-pona",
  sitelenSitelen: "sitelen-sitelen",
  word: "word",
} as const;

/** The Toki Pona card kind, shared by its web and server halves. */
export const tokiPonaKind = defineCardKind<TokiPonaPayload>({
  id: "toki-pona",
  label: "Toki Pona",
  faces: [
    { id: TOKI_FACES.english, label: "English" },
    { id: TOKI_FACES.sitelenPona, label: "sitelen pona" },
    { id: TOKI_FACES.sitelenSitelen, label: "sitelen sitelen" },
    { id: TOKI_FACES.word, label: "word" },
  ],
  defaultDirection: {
    show: [TOKI_FACES.sitelenPona, TOKI_FACES.word],
    recall: [TOKI_FACES.english],
  },
  payload: TokiPonaPayloadSchema,
  payloadHelp:
    '`{ "toki": string, "meanings": string[] }` — `toki` is a word, phrase or sentence in latin letters (lowercase; a capitalised word is a proper name, of Toki Pona letters only; a sentence may end with . ! ? :), `meanings` its English meanings, shown together (1 to 12). E.g. `{ "toki": "wile", "meanings": ["to want", "to need", "to have to", "desire"] }`, `{ "toki": "loje laso", "meanings": ["purple (reddish blue)"] }`. The sitelen sitelen picture is rendered when the card is written; a word the renderer does not know is refused.',
  // One card per text in a deck (its closing mark and commas aside; a proper
  // name's capital counts); meanings may change without making it another card.
  identity: (p) => p.toki.replace(/[.!?:]$/, "").replace(/,/g, ""),
  summary: (p) => `${p.toki} — ${p.meanings.join("; ")}`,
  // "10 more" on a lesson: sentences written by a model (machine/ half).
  generates: { what: "sentences" },
});

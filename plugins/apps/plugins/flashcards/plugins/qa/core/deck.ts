import type { DeckFields } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import type {
  FigureValue,
  TextLook,
} from "@plugins/apps/plugins/flashcards/plugins/field-types/core";

/** The question & answer deck's field ids — its faces' ids, kept from the card kind it was. */
export const QA_FIELDS = {
  key: "key",
  question: "question",
  answer: "answer",
  figure: "figure",
  questionFigure: "question-figure",
  explanation: "explanation",
  details: "details",
  related: "related",
  term: "term",
  difficulty: "difficulty",
  tags: "tags",
} as const;

const prompt: { look: TextLook } = { look: "prompt" };

/**
 * A question & answer deck (interview and study cards, drawn as the
 * prototype draws its ML cards): the question shown, the answer recalled —
 * one way, so no Show / Recall picker; a figure above the answer (or above
 * the question, when the picture is what is asked); Explain and Details
 * folded under the answer; a key, a term, a difficulty and tags kept, not
 * drawn. A card is the same card by its key, else its question.
 */
export const QA_DECK: DeckFields = {
  fields: [
    { id: QA_FIELDS.key, label: "Key", type: "key", role: "meta" },
    {
      id: QA_FIELDS.question,
      label: "Question",
      type: "text",
      role: "face",
      required: true,
      options: prompt,
    },
    {
      id: QA_FIELDS.answer,
      label: "Answer",
      type: "marked",
      role: "face",
      required: true,
    },
    {
      id: QA_FIELDS.figure,
      label: "Figure",
      type: "figure",
      role: "attachment",
      attachTo: QA_FIELDS.answer,
    },
    {
      id: QA_FIELDS.questionFigure,
      label: "Question figure",
      type: "figure",
      role: "attachment",
      attachTo: QA_FIELDS.question,
    },
    {
      id: QA_FIELDS.explanation,
      label: "Explanation",
      type: "text",
      role: "extra",
      fold: "Explain",
    },
    {
      id: QA_FIELDS.details,
      label: "Details",
      type: "text",
      role: "extra",
      fold: "Details",
    },
    {
      id: QA_FIELDS.related,
      label: "Related",
      type: "text-list",
      role: "extra",
      fold: "Details",
    },
    { id: QA_FIELDS.term, label: "Term", type: "text", role: "meta" },
    {
      id: QA_FIELDS.difficulty,
      label: "Difficulty",
      type: "number",
      role: "meta",
    },
    { id: QA_FIELDS.tags, label: "Tags", type: "text-list", role: "meta" },
  ],
  identity: [QA_FIELDS.key, QA_FIELDS.question],
  summary: [QA_FIELDS.question],
  chip: [QA_FIELDS.question],
  defaultDirection: {
    show: [QA_FIELDS.question],
    recall: [QA_FIELDS.answer],
  },
};

/** A question & answer card's payload, typed (what a fixture writes). */
export interface QaCard {
  key?: string;
  question: string;
  /** One marked line, or 2 to 8 marked bullets. */
  answer: string | string[];
  figure?: FigureValue;
  "question-figure"?: FigureValue;
  explanation?: string;
  details?: string;
  related?: string[];
  term?: string;
  difficulty?: number;
  tags?: string[];
}

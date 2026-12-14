import { z } from "zod";
import { defineCardKind } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { figureProblem } from "./figure";
import { parseMarked } from "./marked";
import { splitMath } from "./math";

/** The most bullets one answer lists. */
export const BULLETS_MAX = 8;
/** The most related terms one card names. */
export const RELATED_MAX = 20;
/** The most tags one card carries. */
export const TAGS_MAX = 20;

const normalize = (s: string) => s.trim().replace(/[ \t]+/g, " ");

const plain = (max: number) =>
  z.string().transform(normalize).pipe(z.string().min(1).max(max));

/** Plain text that may hold formulas (`math.ts`): `\( … \)` or `\[ … \]`. */
const withMath = (max: number) =>
  plain(max).superRefine((s, ctx) => {
    const split = splitMath(s);
    if (!split.ok) ctx.addIssue({ code: "custom", message: split.problem });
  });

/** Marked text (`marked.ts`): bold, line breaks, the five entities and formulas. */
const marked = (max: number) =>
  plain(max).superRefine((s, ctx) => {
    const parsed = parseMarked(s);
    if (!parsed.ok) ctx.addIssue({ code: "custom", message: parsed.problem });
  });

export const QaFigureSchema = z.object({
  /**
   * One `<svg>`, coloured by the theme variables (`figure.ts`) — or by fixed
   * colours where the thing drawn has its own (a flag).
   */
  svg: z
    .string()
    .trim()
    .max(20_000)
    .superRefine((s, ctx) => {
      const problem = figureProblem(s);
      if (problem !== null) ctx.addIssue({ code: "custom", message: problem });
    }),
  /** What the figure shows, in words (its accessible name). */
  alt: plain(500),
  /**
   * Where the card draws it: above the answer once revealed (the default —
   * a picture that explains), or above the question (a picture that IS the
   * question: "whose flag is this?").
   */
  side: z.enum(["question", "answer"]).optional(),
});
export type QaFigure = z.infer<typeof QaFigureSchema>;

export const QaPayloadSchema = z.object({
  /**
   * Where the card comes from, stable across edits (a source file's card
   * id): what makes it the same card. Absent: the question is.
   */
  key: plain(200).optional(),
  /** The question, plain text (formulas allowed): all the card shows. */
  question: withMath(500),
  /** The answer: one marked line, or 2 to 8 marked bullets. */
  answer: z.union([
    marked(2000),
    cappedList(marked(1000), { max: BULLETS_MAX }).min(
      2,
      "a list answer has at least two bullets (else write it as one line)",
    ),
  ]),
  /** A drawing, for the cards where a picture is the explanation. */
  figure: QaFigureSchema.optional(),
  /** The idea in plain words, for someone new to it (plain text, formulas allowed). */
  explanation: withMath(4000).optional(),
  /** Dense notes for an expert (plain text, formulas allowed). */
  details: withMath(4000).optional(),
  /** The concept the card is about ("singular value decomposition"). */
  term: plain(200).optional(),
  /** Other cards' terms: what to look at next. */
  related: cappedList(plain(200), { max: RELATED_MAX }).optional(),
  /** 1 must know, 2 expected, 3 deep. */
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  tags: cappedList(plain(100), { max: TAGS_MAX }).optional(),
});
export type QaPayload = z.infer<typeof QaPayloadSchema>;

/** The kind's faces: the question shown, the answer recalled — one way only. */
export const QA_FACES = { question: "question", answer: "answer" } as const;

/** The question & answer card kind, shared by its web and server halves. */
export const qaKind = defineCardKind<QaPayload>({
  id: "question-answer",
  label: "Question & answer",
  faces: [
    { id: QA_FACES.question, label: "Question" },
    { id: QA_FACES.answer, label: "Answer" },
  ],
  defaultDirection: { show: [QA_FACES.question], recall: [QA_FACES.answer] },
  payload: QaPayloadSchema,
  payloadHelp:
    '`{ "question": string, "answer": string | string[], "key"?, "figure"?: { "svg", "alt", "side"?: "question"|"answer" }, "explanation"?, "details"?, "term"?, "related"?: string[], "difficulty"?: 1|2|3, "tags"?: string[] }` — the card shows `question` (plain text) alone; the revealed side shows `answer` (one line, or 2 to 8 bullets; only <b>…</b>, <br> and &lt; &gt; &amp; &quot; &#39; are markup — write a literal < as &lt;), the `figure` above it (one inline <svg> of shapes and text coloured by var(--ink|--muted|--line|--fill|--far|--accent|--surface|--good|--bad), or fixed colours where the thing drawn has its own, like a flag; no scripts, links or url(); `side: "question"` draws it above the question instead, when the picture is what is asked), and `explanation` (plain words for a newcomer), `details` (expert notes) and `related` (other cards\' terms) folded under it. Formulas are LaTeX in `question`, `answer`, `explanation` and `details`: `\\\\( … \\\\)` inline, `\\\\[ … \\\\]` on their own line (never `$…$` — a $ is money); inside them write TeX as is (no &lt;). `key` is the card\'s stable id in its source (what an import matches it by; without one, the question is). E.g. `{ "question": "Precision vs recall: what does each divide by?", "answer": ["<b>Precision</b> = \\\\(\\\\frac{TP}{TP + FP}\\\\)", "<b>Recall</b> = \\\\(\\\\frac{TP}{TP + FN}\\\\)"] }`.',
  identity: (p) => p.key ?? p.question,
  summary: (p) => p.question,
});

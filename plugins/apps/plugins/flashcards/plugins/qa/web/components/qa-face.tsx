import { useState, type ReactElement, type ReactNode } from "react";
import type {
  CardFaceProps,
  CardJson,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { KatexMath } from "@plugins/page/plugins/math/plugins/render/web";
import {
  figureMarkup,
  figureProblem,
  parseMarked,
  QA_FACES,
  QaPayloadSchema,
  splitMath,
  type QaFigure,
  type QaPayload,
} from "../../core";
import "./qa-face.css";

/**
 * One face of a question & answer card. The question alone — no section,
 * no term, nothing in a corner (the prototype's `.f-q`) — under its figure
 * when the figure is what is asked (`side: "question"`). The answer
 * (`.ans`): the figure when the card has one, then the answer as a line or
 * bullets; under it, folded, the explanation in plain words and the
 * expert notes with the related terms — opened one at a time, so the
 * revealed side stays the answer.
 */
export function QaFace({ face, payload, size }: CardFaceProps): ReactElement {
  const card = QaPayloadSchema.parse(payload);
  switch (face) {
    case QA_FACES.question:
      return card.figure?.side === "question" && size !== "chip" ? (
        <div className="fc-qa-asked">
          <Figure figure={card.figure} />
          <div className="fc-qa-question" data-size={size}>
            <WithMath text={card.question} />
          </div>
        </div>
      ) : (
        <div className="fc-qa-question" data-size={size}>
          <WithMath text={card.question} />
        </div>
      );
    case QA_FACES.answer:
      return size === "chip" ? (
        <div className="fc-qa-answer" data-size={size}>
          <Answer answer={card.answer} />
        </div>
      ) : (
        <div className="fc-qa-answer" data-size={size}>
          {card.figure !== undefined && card.figure.side !== "question" ? (
            <Figure figure={card.figure} />
          ) : null}
          <Answer answer={card.answer} />
          <More card={card} />
        </div>
      );
    default:
      return (
        <Text tone="muted">Question & answer cards have no face “{face}”.</Text>
      );
  }
}

/** A card named in a list (the finish screen): its question. */
export function QaCardChip({
  payload,
}: {
  payload: CardJson;
  derived: CardJson | null;
}): ReactElement {
  return (
    <span className="fc-qa-chip">
      <WithMath text={QaPayloadSchema.parse(payload).question} />
    </span>
  );
}

/** A formula, inline or on its own line. */
function Formula({
  tex,
  display,
}: {
  tex: string;
  display: boolean;
}): ReactElement {
  return (
    <KatexMath expression={tex} display={display} className="fc-qa-math" />
  );
}

/** Plain text with its formulas drawn. */
function WithMath({ text }: { text: string }): ReactNode {
  const split = splitMath(text);
  // The payload passed the same split when it was written.
  if (!split.ok)
    throw new Error(
      `flashcards: a stored text's formulas do not pair: ${split.problem}`,
    );
  return split.segments.map((s, i) =>
    s.kind === "math" ? (
      <Formula key={i} tex={s.tex} display={s.display} />
    ) : (
      s.text
    ),
  );
}

function Marked({ text }: { text: string }): ReactNode {
  const parsed = parseMarked(text);
  // The payload passed the same parse when it was written.
  if (!parsed.ok)
    throw new Error(
      `flashcards: a stored answer is not marked text: ${parsed.problem}`,
    );
  return parsed.runs.map((r, i) =>
    r.kind === "br" ? (
      <br key={i} />
    ) : r.kind === "math" ? (
      <Formula
        key={i}
        // KaTeX draws in its own fonts: bold is asked of TeX, not of CSS.
        tex={r.bold ? `\\boldsymbol{${r.tex}}` : r.tex}
        display={r.display}
      />
    ) : r.bold ? (
      <b key={i}>{r.text}</b>
    ) : (
      r.text
    ),
  );
}

function Answer({ answer }: { answer: QaPayload["answer"] }): ReactElement {
  if (typeof answer === "string")
    return (
      <div className="fc-qa-a">
        <Marked text={answer} />
      </div>
    );
  return (
    <ul className="fc-qa-bullets">
      {answer.map((b, i) => (
        <li key={i}>
          <Marked text={b} />
        </li>
      ))}
    </ul>
  );
}

function Figure({ figure }: { figure: QaFigure }): ReactElement {
  // Checked on write; checked again here because it is drawn as markup.
  const problem = figureProblem(figure.svg);
  if (problem !== null)
    throw new Error(`flashcards: a stored figure is refused: ${problem}`);
  return (
    <div
      className="fc-qa-figure"
      role="img"
      aria-label={figure.alt}
      // An allow-listed SVG of shapes and text (figure.ts), never a script or a link.
      dangerouslySetInnerHTML={{ __html: figureMarkup(figure.svg) }}
    />
  );
}

type Fold = "explain" | "details";

/** The folded extras: one opened at a time, each by its own word. */
function More({ card }: { card: QaPayload }): ReactNode {
  const [open, setOpen] = useState<Fold | null>(null);
  const related = card.related ?? [];
  const folds: { id: Fold; label: string }[] = [];
  if (card.explanation !== undefined)
    folds.push({ id: "explain", label: "Explain" });
  if (card.details !== undefined || related.length > 0)
    folds.push({ id: "details", label: "Details" });
  if (folds.length === 0) return null;
  return (
    <div className="fc-qa-more">
      <div className="fc-qa-folds">
        {folds.map((f) => (
          <button
            key={f.id}
            type="button"
            className="fc-qa-fold"
            aria-expanded={open === f.id}
            onClick={(e) => {
              setOpen((cur) => (cur === f.id ? null : f.id));
              // Space and Enter belong to the round (reveal / Right), not to this button.
              e.currentTarget.blur();
            }}
          >
            {f.label}
          </button>
        ))}
      </div>
      {open === "explain" && card.explanation !== undefined ? (
        <p className="fc-qa-extra">
          <WithMath text={card.explanation} />
        </p>
      ) : null}
      {open === "details" ? (
        <div className="fc-qa-extra">
          {card.details !== undefined ? (
            <p>
              <WithMath text={card.details} />
            </p>
          ) : null}
          {related.length > 0 ? (
            <p className="fc-qa-related">
              <span>Related</span> {related.join(" · ")}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

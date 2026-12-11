import { z } from "zod";
import { CardJsonSchema, type CardJson } from "./entity";

/** One side a card of a kind can show or ask for (Toki Pona: English, sitelen pona, …). */
export interface CardFace {
  /** Stable id, stored in a deck's shown / recalled faces and in memory directions. */
  readonly id: string;
  /** What the face is called in the UI ("sitelen pona"). */
  readonly label: string;
}

/** What a kind's payload schema refused, in words an agent can act on. */
export type PayloadCheck =
  | { readonly ok: true; readonly payload: CardJson }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * What a card kind declares — the browser-safe half every runtime shares.
 * Card kinds are code, decks are data: a deck names its kind by `id`, and
 * every consumer (the tools, home, the round) uses only this contract.
 */
export interface CardKindSpec<P extends CardJson> {
  readonly id: string;
  readonly label: string;
  readonly faces: readonly CardFace[];
  /** The direction a new deck of this kind starts on. */
  readonly defaultDirection: {
    readonly show: readonly string[];
    readonly recall: readonly string[];
  };
  /** The authored payload: what an agent writes, checked on every write. */
  readonly payload: z.ZodType<P>;
  /**
   * The payload's shape in words, with an example — what the tools tell an
   * agent (`{"toki": "loje", "meanings": ["red", "reddish"]}`).
   */
  readonly payloadHelp: string;
  /**
   * What makes two cards the same card within a deck (Toki Pona: its text).
   * A write adding a card whose identity the deck already holds is refused,
   * naming the card to place instead — so a card shared by two sections stays
   * one card.
   */
  readonly identity: (payload: P) => string;
  /** One line naming the card for an agent (`flashcards_read_deck`). */
  readonly summary: (payload: P) => string;
  /**
   * More cards for a lesson, written by a model from the lesson's notes
   * (Toki Pona: sentences): `what` names them in the UI ("10 more
   * sentences"). Absent: the kind writes none. Declared here so the page
   * knows to offer it; the kind's server half implements `generate`.
   */
  readonly generates?: { readonly what: string };
}

/**
 * A declared card kind. Its methods take the stored JSON (`unknown` to a
 * generic consumer) and parse it with the kind's schema first, so a consumer
 * never names a kind's payload type.
 */
export interface CardKind {
  readonly id: string;
  readonly label: string;
  readonly faces: readonly CardFace[];
  readonly defaultDirection: CardKindSpec<CardJson>["defaultDirection"];
  readonly payloadHelp: string;
  /** Parse an authored payload; the problems name each refused path. */
  readonly checkPayload: (raw: unknown) => PayloadCheck;
  readonly identity: (payload: CardJson) => string;
  readonly summary: (payload: CardJson) => string;
  readonly generates?: CardKindSpec<CardJson>["generates"];
}

function problemsOf(error: z.ZodError): string[] {
  return error.issues.map((i) =>
    i.path.length === 0 ? i.message : `${i.path.join(".")}: ${i.message}`,
  );
}

/** Declare a card kind (in its plugin's `core/`), for its web and server contributions. */
export function defineCardKind<P extends CardJson>(
  spec: CardKindSpec<P>,
): CardKind {
  const faceIds = new Set(spec.faces.map((f) => f.id));
  if (faceIds.size !== spec.faces.length)
    throw new Error(`card kind ${spec.id}: two faces share an id`);
  for (const f of [
    ...spec.defaultDirection.show,
    ...spec.defaultDirection.recall,
  ])
    if (!faceIds.has(f))
      throw new Error(
        `card kind ${spec.id}: default direction names unknown face ${f}`,
      );
  const parse = (raw: unknown): P => spec.payload.parse(raw);
  return {
    id: spec.id,
    label: spec.label,
    faces: spec.faces,
    defaultDirection: spec.defaultDirection,
    payloadHelp: spec.payloadHelp,
    checkPayload(raw) {
      const parsed = spec.payload.safeParse(raw);
      if (!parsed.success)
        return { ok: false, problems: problemsOf(parsed.error) };
      // The stored JSON is the parsed value (normalized: trimmed, defaults).
      return { ok: true, payload: CardJsonSchema.parse(parsed.data) };
    },
    identity: (payload) => spec.identity(parse(payload)),
    summary: (payload) => spec.summary(parse(payload)),
    ...(spec.generates === undefined ? {} : { generates: spec.generates }),
  };
}

/** What a face renderer is given: one card's face. */
export interface CardFaceProps {
  /** The card kind's id — what the face slot dispatches on. */
  readonly kind: string;
  /** Which face to draw (one of the kind's `faces`). */
  readonly face: string;
  readonly payload: CardJson;
  /** What the server derived when the card was written; null when the kind derives nothing. */
  readonly derived: CardJson | null;
  /** Where it is drawn: the card itself, the answer under it, or a small chip. */
  readonly size: "card" | "answer" | "chip";
}

import type { GenerationRow } from "@plugins/apps/plugins/flashcards/plugins/generate/web";
import { useState, type ReactElement } from "react";
import type {
  CardId,
  CardJson,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  Flashcards,
  useCardKindParts,
} from "@plugins/apps/plugins/flashcards/plugins/decks/web";
import {
  nextStep,
  restLabel,
  type Answer,
  type DeckProgress,
  type LoggedAnswer,
  type RoundState,
  type RoundView,
} from "@plugins/apps/plugins/flashcards/plugins/memory/core";
import type {
  DeckRow,
  NodeRow,
  PlacementRow,
} from "@plugins/apps/plugins/flashcards/plugins/selector/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { gestureOf } from "@plugins/primitives/plugins/link-gesture/web";
import { PLAIN_GESTURE } from "@plugins/primitives/plugins/link-gesture/core";
import { useSurfaceShortcuts } from "@plugins/primitives/plugins/shortcuts/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { keyActivatesFocusedControl } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { AskButton } from "@plugins/apps/plugins/flashcards/plugins/ask/web";
import { lastAnswerOf } from "@plugins/apps/plugins/flashcards/plugins/ask/core";
import { roundPane } from "../panes";
import { SidePane, type AskTarget, type SideContent } from "./side-pane";

const closeIcon = symbol("close");
const settingsIcon = symbol("tune");

/** Everything a round's screens read, loaded. */
export interface RoundData {
  readonly view: RoundView;
  readonly deck: DeckRow;
  readonly cards: ReadonlyMap<
    CardId,
    { id: CardId; payload: CardJson; derived: CardJson | null }
  >;
  readonly nodes: readonly NodeRow[];
  /** Where each of the deck's cards sits (the revealed card's sections). */
  readonly placements: readonly PlacementRow[];
  readonly progress: DeckProgress;
  /** Each lesson's last "10 more" (the settings pane's lesson rows). */
  readonly generations: readonly GenerationRow[];
  /** The stored answers, then the ones given here not stored yet. */
  readonly answers: readonly LoggedAnswer[];
  readonly state: RoundState;
}

/**
 * Each card cleared so far, in the order it was cleared: whether it took
 * more than one try (the prototype's `.segs i.ok` / `.again`).
 */
export function clearedInOrder(answers: readonly LoggedAnswer[]): boolean[] {
  const missed = new Set<CardId>();
  const out: boolean[] = [];
  for (const a of [...answers].sort((x, y) => x.seq - y.seq)) {
    if (a.answer === "wrong") missed.add(a.cardId);
    else out.push(missed.has(a.cardId));
  }
  return out;
}

/**
 * Which face a card shows and which it asks for: one of the round's
 * direction's (shown × recalled) pairs, picked by the card's place in the
 * round, so the same card asks the same way on a reload.
 */
function facesOf(
  round: RoundView["round"],
  cardId: CardId,
): { from: string; to: string } {
  const pairs = round.show.flatMap((from) =>
    round.recall.map((to) => ({ from, to })),
  );
  if (pairs.length === 0)
    throw new Error(`flashcards round ${round.id} has no direction`);
  const i = Math.max(0, round.items.indexOf(cardId));
  return pairs[(i * 5 + 1) % pairs.length]!;
}

/** The titles of the sections a card sits in, in the deck's tree order. */
function sectionsOf(data: RoundData, cardId: CardId): string[] {
  const placed = new Set(
    data.placements.filter((p) => p.cardId === cardId).map((p) => p.nodeId),
  );
  return data.nodes.filter((n) => placed.has(n.id)).map((n) => n.title);
}

/**
 * The study screen (the prototype's `.study`, scenes `card`,
 * `card-revealed`, `card-settings`): close, the progress segments and the
 * settings button; one bare card — nothing on it but its face — revealed by
 * a click or Space; then Wrong / Right / Not soon, each saying what it will
 * do. Keys: Space / Enter reveal; 1 / ←, 2 / → / Space, 3 / ↑ answer; S or
 * `,` the settings; Esc closes the side pane, else leaves. No key is shown.
 */
export function StudyScreen({
  data,
  onAnswer,
}: {
  data: RoundData;
  onAnswer: (turn: { seq: number; cardId: CardId; answer: Answer }) => void;
}): ReactElement {
  const { view, state } = data;
  const cardId = state.queue[0];
  if (cardId === undefined)
    throw new Error("the study screen is drawn for a round with a card left");
  const [revealedSeq, setRevealedSeq] = useState<number | null>(null);
  const [side, setSide] = useState<SideContent | null>(null);
  const back = roundPane.useBack();
  const revealed = revealedSeq === state.nextSeq;
  const reveal = () => setRevealedSeq(state.nextSeq);
  const answer = (a: Answer) => {
    if (!revealed) return;
    // The thread is the card's turn: answering puts it away with the card.
    setSide((cur) => (cur?.kind === "ask" ? null : cur));
    onAnswer({ seq: state.nextSeq, cardId, answer: a });
  };
  const toggleSettings = () =>
    setSide((cur) => (cur?.kind === "settings" ? null : { kind: "settings" }));
  // Only once the answer is shown: before, there is nothing to ask about.
  const toggleAsk = () => {
    if (!revealed) return;
    setSide((cur) => (cur?.kind === "ask" ? null : { kind: "ask" }));
  };
  const leave = () => back?.(PLAIN_GESTURE);

  useSurfaceShortcuts([
    {
      id: "flashcards.reveal",
      keys: "space",
      label: "Show the answer / Right",
      group: "Flashcards",
      // Space on a control reached by keyboard (Send, a suggestion,
      // Retry, Wrong) is that control's, never also the card's answer.
      when: (e: KeyboardEvent) => !keyActivatesFocusedControl(e),
      handler: () => (revealed ? answer("right") : reveal()),
    },
    {
      id: "flashcards.reveal-enter",
      keys: "enter",
      label: "Show the answer",
      group: "Flashcards",
      when: (e: KeyboardEvent) => !revealed && !keyActivatesFocusedControl(e),
      handler: reveal,
    },
    ...(
      [
        ["wrong", "1", "Wrong"],
        ["wrong", "arrowleft", "Wrong"],
        ["right", "2", "Right"],
        ["right", "arrowright", "Right"],
        ["far", "3", "Not soon"],
        ["far", "arrowup", "Not soon"],
      ] as const
    ).map(([a, keys, label]) => ({
      id: `flashcards.answer-${keys}`,
      keys,
      label,
      group: "Flashcards",
      when: () => revealed,
      handler: () => answer(a),
    })),
    {
      id: "flashcards.settings-s",
      keys: "s",
      label: "Settings",
      group: "Flashcards",
      handler: toggleSettings,
    },
    {
      id: "flashcards.settings-comma",
      keys: ",",
      label: "Settings",
      group: "Flashcards",
      handler: toggleSettings,
    },
    {
      id: "flashcards.ask",
      keys: "a",
      label: "Ask about this card",
      group: "Flashcards",
      when: () => revealed,
      handler: toggleAsk,
    },
    {
      id: "flashcards.close",
      keys: "escape",
      label: "Close the side pane, else leave the round",
      group: "Flashcards",
      handler: () => (side !== null ? setSide(null) : leave()),
    },
  ]);

  const cleared = clearedInOrder(data.answers);
  const total = [...state.outcomes.keys()].filter(
    (id) => !view.goneCardIds.includes(id),
  ).length;
  const missed = state.missed.has(cardId);
  const step = view.steps.find((s) => s.cardId === cardId)?.step ?? null;
  const rest = (a: Answer) =>
    `rests ${restLabel(nextStep(step, { answer: a, missedThisRound: missed }).step)}`;
  const left = state.queue.length - 1;
  const card = data.cards.get(cardId);
  const ask: AskTarget | null =
    revealed && card !== undefined
      ? {
          card: { id: cardId, kind: data.deck.kind, payload: card.payload },
          turn: { roundId: view.round.id, seq: state.nextSeq },
          last: lastAnswerOf({ missedThisRound: missed, step }),
        }
      : null;

  return (
    <div
      className="fc-round"
      data-side={side !== null ? "" : undefined}
      data-asking={side?.kind === "ask" ? "" : undefined}
    >
      <Scroll className="fc-round-main">
        <div className="fc-study">
          <div className="fc-study-bar">
            <button
              type="button"
              className="fc-icon-btn"
              aria-label="Leave"
              disabled={back === null}
              onClick={(e) => back?.(gestureOf(e))}
            >
              <Icon icon={closeIcon} />
            </button>
            <div
              className="fc-segs"
              role="progressbar"
              aria-label="Cards cleared"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={cleared.length}
            >
              {Array.from({ length: total }, (_, i) => (
                <i
                  key={i}
                  data-state={
                    i < cleared.length
                      ? cleared[i]
                        ? "again"
                        : "ok"
                      : undefined
                  }
                />
              ))}
            </div>
            <button
              type="button"
              className="fc-icon-btn"
              aria-label="Settings"
              aria-pressed={side?.kind === "settings"}
              title="Settings"
              onClick={toggleSettings}
            >
              <Icon icon={settingsIcon} />
            </button>
          </div>
          <div className="fc-stage">
            <CardView
              key={state.nextSeq}
              data={data}
              cardId={cardId}
              revealed={revealed}
              onReveal={reveal}
              asking={side?.kind === "ask"}
              onAsk={toggleAsk}
            />
            {revealed ? (
              <div className="fc-answers">
                <button
                  type="button"
                  className="fc-ab"
                  data-answer="wrong"
                  title="It comes back in this round until you get it right"
                  onClick={() => answer("wrong")}
                >
                  Wrong
                  <small>
                    {left > 1 ? "again in a few cards" : "again next"}
                  </small>
                </button>
                <button
                  type="button"
                  className="fc-ab"
                  data-answer="right"
                  title="A known card rests before it can come back. Each right answer in a row makes the rest longer"
                  onClick={() => answer("right")}
                >
                  Right<small>{rest("right")}</small>
                </button>
                <button
                  type="button"
                  className="fc-ab"
                  data-answer="far"
                  title="I know this cold: skip ahead to a much longer rest"
                  onClick={() => answer("far")}
                >
                  Not soon<small>{rest("far")}</small>
                </button>
              </div>
            ) : (
              <div className="fc-answers" data-one="">
                <button
                  type="button"
                  className="fc-ab"
                  data-answer="show"
                  onClick={reveal}
                >
                  Show answer
                </button>
              </div>
            )}
          </div>
        </div>
      </Scroll>
      <SidePane
        content={side}
        data={data}
        ask={ask}
        onClose={() => setSide(null)}
      />
    </div>
  );
}

/**
 * The card (the prototype's `.card`): its shown face alone; revealed, the
 * recalled face under a dashed rule, then the card's other faces small, and
 * along its top where it comes from (`.meta`): deck, sections, direction.
 * A click on a hidden card reveals it.
 */
function CardView({
  data,
  cardId,
  revealed,
  onReveal,
  asking,
  onAsk,
}: {
  data: RoundData;
  cardId: CardId;
  revealed: boolean;
  onReveal: () => void;
  /** Whether the card's thread is open beside it. */
  asking: boolean;
  onAsk: () => void;
}): ReactElement {
  const { deck, view } = data;
  const card = data.cards.get(cardId);
  if (card === undefined)
    throw new Error(
      `flashcards round ${view.round.id}: card ${cardId} not read`,
    );
  const kind = useCardKindParts(deck.kind)?.kind;
  const { from, to } = facesOf(view.round, cardId);
  const faces = kind?.faces ?? [];
  const others = faces.map((f) => f.id).filter((f) => f !== from && f !== to);
  const labelOf = (f: string) => faces.find((x) => x.id === f)?.label ?? f;
  const sections = sectionsOf(data, cardId);
  const face = (f: string, size: "card" | "answer" | "chip") => (
    <Flashcards.CardKind.Dispatch
      key={f}
      kind={deck.kind}
      face={f}
      payload={card.payload}
      derived={card.derived}
      size={size}
    />
  );
  return (
    // The card is the reveal's large target; Space / Enter and the Show
    // answer button are its keyboard and button forms.
    <div
      className="fc-card"
      data-revealed={revealed ? "" : undefined}
      onClick={revealed ? undefined : onReveal}
    >
      {revealed ? (
        // Where the card comes from, once its answer is out: before, the
        // section could give it away.
        <div className="fc-card-meta">
          <span className="fc-card-deck">
            <b aria-hidden />
            {deck.name}
          </span>
          {sections.length > 0 ? (
            <span className="fc-card-section">{sections.join(" · ")}</span>
          ) : null}
          {/* A kind with one way to ask (question → answer) has no direction worth naming. */}
          {faces.length > 2 ? (
            <span className="fc-card-dir">
              {labelOf(from)} → {labelOf(to)}
            </span>
          ) : null}
        </div>
      ) : null}
      {face(from, "card")}
      {revealed ? (
        <div className="fc-ans">
          {face(to, "answer")}
          {others.length > 0 ? (
            <div className="fc-also">{others.map((f) => face(f, "chip"))}</div>
          ) : null}
        </div>
      ) : null}
      {revealed ? (
        <AskButton
          cardId={cardId}
          turn={{ roundId: view.round.id, seq: data.state.nextSeq }}
          open={asking}
          onToggle={onAsk}
        />
      ) : null}
    </div>
  );
}

import type { Preset } from "@plugins/apps/plugins/flashcards/plugins/presets/core";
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
  ANSWERS,
  nextStep,
  restLabel,
  type ClearedCard,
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
const chevronIcon = symbol("chevron-right");
const checkIcon = symbol("check");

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
  /** The deck's saved selections (the settings pane's chips). */
  readonly presets: readonly Preset[];
  /** The stored answers, then the ones given here not stored yet. */
  readonly answers: readonly LoggedAnswer[];
  readonly state: RoundState;
}

const ANSWER_NAME: Record<Answer, string> = {
  wrong: "Wrong",
  right: "Right",
  far: "Not soon",
};

/**
 * The step a cleared card had before the answer that clears it — where a
 * change of that answer starts from (`AnswerBefore`): `unknown` for an answer
 * logged before rounds recorded it (it cannot be changed). A stored answer
 * carries it; one given here and not stored yet has the card's step as the
 * live read still holds it, or the one of the stored answer it changes.
 */
function stepBefore(
  data: RoundData,
  seq: number,
): { kind: "known"; step: number | null } | { kind: "unknown" } {
  const stored = data.view.answers.find((a) => a.seq === seq);
  if (stored !== undefined)
    return stored.before === null
      ? { kind: "unknown" }
      : { kind: "known", step: stored.before.step };
  const given = data.answers.find((a) => a.seq === seq);
  if (given === undefined)
    throw new Error(`flashcards round: no answer at seq ${seq}`);
  if (given.amends !== null) return stepBefore(data, given.amends);
  const step =
    data.view.steps.find((s) => s.cardId === given.cardId)?.step ?? null;
  return { kind: "known", step };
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
  onAnswer: (turn: LoggedAnswer) => void;
}): ReactElement {
  const { view, state } = data;
  const cardId = state.queue[0];
  if (cardId === undefined)
    throw new Error("the study screen is drawn for a round with a card left");
  const [revealedSeq, setRevealedSeq] = useState<number | null>(null);
  const [side, setSide] = useState<SideContent | null>(null);
  // The past card looked at (a cleared segment clicked), while it is still
  // cleared: changed to wrong, it is back in the round and the look ends.
  const [lookingAt, setLookingAt] = useState<CardId | null>(null);
  const looked = state.cleared.find((c) => c.cardId === lookingAt) ?? null;
  const back = roundPane.useBack();
  const revealed = revealedSeq === state.nextSeq;
  const reveal = () => setRevealedSeq(state.nextSeq);
  const answer = (a: Answer) => {
    if (!revealed) return;
    // The thread is the card's turn: answering puts it away with the card.
    setSide((cur) => (cur?.kind === "ask" ? null : cur));
    onAnswer({ seq: state.nextSeq, cardId, answer: a, amends: null });
  };
  const lookAt = (c: CardId) => {
    // The thread is the current card's: looking back puts it away.
    setSide((cur) => (cur?.kind === "ask" ? null : cur));
    setLookingAt((cur) => (cur === c ? null : c));
  };
  const stopLooking = () => setLookingAt(null);
  /** Change the looked-at card's answer (the same one: just back to the round). */
  const change = (a: Answer) => {
    if (looked === null) return;
    setLookingAt(null);
    if (a === looked.answer) return;
    onAnswer({
      seq: state.nextSeq,
      cardId: looked.cardId,
      answer: a,
      amends: looked.seq,
    });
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
      handler: () =>
        looked !== null ? stopLooking() : revealed ? answer("right") : reveal(),
    },
    {
      id: "flashcards.reveal-enter",
      keys: "enter",
      label: "Show the answer / back to the round",
      group: "Flashcards",
      when: (e: KeyboardEvent) =>
        (looked !== null || !revealed) && !keyActivatesFocusedControl(e),
      handler: () => (looked !== null ? stopLooking() : reveal()),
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
      when: () => revealed || looked !== null,
      handler: () => (looked !== null ? change(a) : answer(a)),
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
      when: () => revealed && looked === null,
      handler: toggleAsk,
    },
    {
      id: "flashcards.close",
      keys: "escape",
      label: "Close the side pane, else back to the round, else leave it",
      group: "Flashcards",
      handler: () =>
        side !== null
          ? setSide(null)
          : looked !== null
            ? stopLooking()
            : leave(),
    },
  ]);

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
    revealed && looked === null && card !== undefined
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
              aria-valuenow={state.cleared.length}
            >
              {Array.from({ length: total }, (_, i) => {
                const c = state.cleared[i];
                if (c === undefined) return <i key={i} />;
                const bar = <i data-state={c.again ? "again" : "ok"} />;
                // A past card is a button: look back at it, change its answer.
                return stepBefore(data, c.seq).kind === "unknown" ? (
                  <span
                    key={c.cardId}
                    className="fc-seg"
                    title={`Card ${i + 1} · ${ANSWER_NAME[c.answer]} — answered before answers could be changed`}
                  >
                    {bar}
                  </span>
                ) : (
                  <button
                    key={c.cardId}
                    type="button"
                    className="fc-seg"
                    aria-label={`Card ${i + 1}: ${ANSWER_NAME[c.answer]}`}
                    title={`Card ${i + 1} · ${ANSWER_NAME[c.answer]} — look back, change the answer`}
                    aria-pressed={looked?.cardId === c.cardId}
                    onClick={() => lookAt(c.cardId)}
                  >
                    {bar}
                  </button>
                );
              })}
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
            {looked !== null ? (
              <LookBack
                data={data}
                looked={looked}
                index={state.cleared.indexOf(looked)}
                onChange={change}
                onBack={stopLooking}
              />
            ) : (
              <>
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
              </>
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
 * A past card looked back at (the prototype's `card-review` scene): a strip
 * naming it and the answer given, with the way back to the round; the card
 * revealed; and the answers again — the one given marked ("your answer", a
 * press goes back), each other saying what picking it now does: Wrong sends
 * the card back into the round, Right / Not soon rest it from the step it
 * had before.
 */
function LookBack({
  data,
  looked,
  index,
  onChange,
  onBack,
}: {
  data: RoundData;
  looked: ClearedCard;
  index: number;
  onChange: (a: Answer) => void;
  onBack: () => void;
}): ReactElement {
  const before = stepBefore(data, looked.seq);
  if (before.kind === "unknown")
    throw new Error(
      `flashcards round: card ${looked.cardId} cannot be changed, yet it is looked at`,
    );
  const rest = (a: Answer) =>
    `rests ${restLabel(nextStep(before.step, { answer: a, missedThisRound: looked.again }).step)}`;
  const sub: Record<Answer, string> = {
    wrong: "back in a few cards",
    right: rest("right"),
    far: rest("far"),
  };
  const title: Record<Answer, string> = {
    wrong:
      "Change to Wrong: it comes back in this round until you get it right",
    right: "Change to Right: it rests before it comes back",
    far: "Change to Not soon: a much longer rest",
  };
  return (
    <>
      <div className="fc-lookback">
        <span>
          <b>Card {index + 1}</b> · you answered {ANSWER_NAME[looked.answer]}
        </span>
        <button type="button" title="Back to the round" onClick={onBack}>
          Back to card {data.state.cleared.length + 1}
          <Icon icon={chevronIcon} />
        </button>
      </div>
      <CardView
        key={`look-${looked.cardId}`}
        data={data}
        cardId={looked.cardId}
        revealed
        onReveal={onBack}
        asking={false}
        onAsk={null}
      />
      <div className="fc-answers">
        {ANSWERS.map((a) => {
          const given = a === looked.answer;
          return (
            <button
              key={a}
              type="button"
              className="fc-ab"
              data-answer={a}
              data-given={given ? "" : undefined}
              aria-pressed={given}
              title={given ? "Your answer: keep it" : title[a]}
              onClick={() => onChange(a)}
            >
              {ANSWER_NAME[a]}
              <small>
                {given ? (
                  <>
                    <Icon icon={checkIcon} /> your answer
                  </>
                ) : (
                  sub[a]
                )}
              </small>
            </button>
          );
        })}
      </div>
    </>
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
  /** Null: no thread for this card here (a past card looked back at). */
  onAsk: (() => void) | null;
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
      {revealed && onAsk !== null ? (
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

import { useRef, useState, type ReactElement, type ReactNode } from "react";
import type {
  CardId,
  CardJson,
  DeckFields,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  FieldView,
  useDeckModel,
  useFieldTypeParts,
  type FieldTypeParts,
} from "@plugins/apps/plugins/flashcards/plugins/decks/web";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { ResourceErrorInline } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  hoverRevealGroup,
  hoverRevealTarget,
} from "@plugins/primitives/plugins/hover-reveal/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import {
  Button,
  cn,
  Input,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  FoldMotion,
  useCollapsible,
} from "@plugins/primitives/plugins/collapsible/web";
import {
  findScrollParent,
  scrollChildIntoView,
  useStickyScroll,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { focusElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { formatRelativeTime } from "@plugins/primitives/plugins/relative-time/web";
import { useSurfaceShortcuts } from "@plugins/primitives/plugins/shortcuts/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  ASK_QUESTIONS_PER_THREAD,
  askCardEndpoint,
  inlineRuns,
  retryReplyEndpoint,
  rewindThreadEndpoint,
  type AskReply,
  type LastAnswer,
} from "../../core";
import {
  splitThreads,
  useCardMessages,
  type AskMessageRow,
  type Turn,
} from "../internal/reads";
import "./ask.css";

const closeIcon = symbol("close");
const eyeIcon = symbol("visibility");
const chevronIcon = symbol("chevron-right");
const sendIcon = symbol("arrow-upward");
const rewindIcon = symbol("undo");

/** How many suggestions an empty thread offers, and how many stay after a reply. */
const SUGGESTIONS_FIRST = 4;
const SUGGESTIONS_AFTER = 2;

/** The card a thread is about, as the round has it. */
export interface AskCard {
  readonly id: CardId;
  /** The deck's fields. */
  readonly fields: DeckFields;
  readonly payload: CardJson;
}

/**
 * A card's ask thread (the prototype's `askPane()`): the head (the card's
 * glyph and name, close), the strip with the card and how the user last
 * answered it, the earlier threads folded, this turn's thread, and at the
 * foot the suggested questions and the field. Drawn inside the round's side
 * pane.
 */
export function AskThread({
  card,
  turn,
  last,
  onClose,
  barBand = false,
}: {
  card: AskCard;
  turn: Turn;
  last: LastAnswer;
  onClose: () => void;
  /**
   * The head is the line the app's floating action bar sits on (the round's
   * pane at the surface's top-right corner): it names itself the bar's
   * anchor and leaves the bar its room (ask.css).
   */
  barBand?: boolean;
}): ReactElement {
  const model = useDeckModel(card.fields);
  const partsOf = useFieldTypeParts();
  const rows = useCardMessages(card.id);
  const ask = model.ask;
  // The parts of the type the agent's rows are written in, if the deck has them.
  const parts = ask.lines === null ? null : partsOf(ask.lines.type);
  const name = ask.name(card.payload);
  const glyph =
    ask.glyph !== null && model.fills(card.payload, null).has(ask.glyph.id)
      ? ask.glyph
      : null;
  return (
    <>
      <div
        className={cn("fc-ask-head", barBand && "anchor-floating-bar-band")}
        data-bar-band={barBand ? "" : undefined}
      >
        <span className="fc-ask-ttl">
          {glyph === null ? null : (
            <span className="fc-ask-glyph">
              <FieldView
                model={model}
                field={glyph}
                card={{ payload: card.payload, derived: null }}
                size="glyph"
              />
            </span>
          )}
          <b className="fc-ask-title">{name}</b>
        </span>
        <button
          type="button"
          className="fc-ask-close"
          aria-label="Close"
          title="Close"
          onClick={onClose}
        >
          <Icon icon={closeIcon} />
        </button>
      </div>
      <div
        className="fc-ask-ctx"
        title="The agent sees this card, both sides, and how you answered it"
      >
        <span className="fc-ask-ctx-q">{ask.line(card.payload)}</span>
        <span className="fc-ask-ctx-last">
          <LastAnswerWords last={last} />
        </span>
        <span className="fc-ask-ctx-eye">
          <Icon icon={eyeIcon} />
        </span>
      </div>
      {rows.status === "loading" ? (
        <div className="fc-ask-thread">
          <Loading variant="spinner" />
        </div>
      ) : rows.status === "error" ? (
        <div className="fc-ask-thread">
          <ResourceErrorInline
            variant="block"
            subject="this card's questions"
            error={rows.error}
            refetch={rows.refetch}
          />
        </div>
      ) : (
        <Thread
          card={card}
          parts={parts}
          turn={turn}
          rows={rows.data}
          name={name}
        />
      )}
    </>
  );
}

function LastAnswerWords({ last }: { last: LastAnswer }): ReactNode {
  switch (last.kind) {
    case "missed-now":
      return (
        <>
          <b data-tone="wrong">Again</b> a few cards ago
        </>
      );
    case "shaky":
      return (
        <>
          <b data-tone="shaky">Shaky</b> last time · rested {last.rested}
        </>
      );
    case "new":
      return "New card, not answered before";
    case "wrong-before":
      return (
        <>
          <b data-tone="wrong">Again</b> last time
        </>
      );
    case "right":
      return (
        <>
          <b data-tone="right">Good</b> last time · rested {last.rested}
        </>
      );
  }
}

function Thread({
  card,
  parts,
  turn,
  rows,
  name,
}: {
  card: AskCard;
  parts: FieldTypeParts | null;
  turn: Turn;
  rows: readonly AskMessageRow[];
  name: string;
}): ReactElement {
  const model = useDeckModel(card.fields);
  // The messages a rewind removed, hidden at once until the live read drops them.
  const [rewound, setRewound] = useState<ReadonlySet<string>>(new Set());
  const split = splitThreads(rows, turn);
  const past = split.past;
  const current = split.current.filter((m) => !rewound.has(m.id));
  const ask = useEndpointMutation(askCardEndpoint);
  const rewind = useEndpointMutation(rewindThreadEndpoint);
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  // Each question sent follows the thread to its foot again.
  const [sent, setSent] = useState(0);
  const { scrollRef, bottomSentinel } = useStickyScroll({ followKey: sent });
  // The question just sent, drawn until the live read holds it.
  const [sending, setSending] = useState<{
    text: string;
    before: number;
  } | null>(null);
  const shownSending =
    sending !== null && current.length <= sending.before ? sending : null;

  // A host without the computer (the website's demo): the threads are read,
  // nothing is asked — the field says why.
  const unavailable = ask.kind === "unavailable" ? ask.message : null;
  const busy =
    shownSending !== null || current.some((m) => m.state === "pending");
  const questions = current.filter((m) => m.role === "user").length;
  const full = questions >= ASK_QUESTIONS_PER_THREAD;
  const asked = new Set(
    rows.flatMap((m) => (m.role === "user" && m.text !== null ? [m.text] : [])),
  );
  const suggestions = model.ask
    .suggestions(card.payload)
    .filter((q) => !asked.has(q))
    .slice(0, current.length === 0 ? SUGGESTIONS_FIRST : SUGGESTIONS_AFTER);

  const count = current.length + (shownSending === null ? 0 : 1);

  useSurfaceShortcuts([
    {
      id: "flashcards.ask-focus",
      keys: "/",
      label: "Type a question",
      group: "Flashcards",
      handler: () => focusElement(inputRef.current, { reveal: true }),
    },
  ]);

  const send = (raw: string) => {
    const question = raw.trim();
    if (ask.kind === "unavailable" || question.length === 0 || busy || full)
      return;
    // A suggestion ending in "…" is the start of a question: finish it.
    if (question.endsWith("…")) {
      setDraft(`${question.slice(0, -1)} `);
      focusElement(inputRef.current, { reveal: true });
      return;
    }
    setDraft("");
    setSent((n) => n + 1);
    setSending({ text: question, before: current.length });
    void ask
      .mutateAsync({
        params: { roundId: turn.roundId },
        body: { seq: turn.seq, cardId: card.id, question },
      })
      .then(
        (res) => {
          if (res.kind === "asked") return;
          setSending(null);
          setDraft(question);
          toast({
            type: "flashcards-ask-refused",
            category: "other",
            title: "Not asked",
            description: refusedWords[res.kind],
          });
        },
        (err: unknown) => {
          setSending(null);
          setDraft(question);
          throw err;
        },
      );
  };

  // Rewind to a question: it and what follows go, and it comes back in the
  // field to be edited and asked again. Not while a question is being sent
  // (it has no row yet), nor where nothing can be asked.
  const canRewind = rewind.kind !== "unavailable" && shownSending === null;
  const rewindTo = (message: AskMessageRow) => {
    if (rewind.kind === "unavailable") return;
    const ids = current.filter((m) => m.pos >= message.pos).map((m) => m.id);
    const unhide = () =>
      setRewound((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
    setRewound((prev) => new Set([...prev, ...ids]));
    // The last question sent is stored by now (`canRewind`): its placeholder
    // must not come back once the thread is shorter than when it was sent.
    setSending(null);
    setDraft(message.text ?? "");
    focusElement(inputRef.current, { reveal: true });
    void rewind.mutateAsync({ params: { messageId: message.id } }).then(
      (res) => {
        if (res.kind === "rewound") return;
        unhide();
        toast({
          type: "flashcards-ask-refused",
          category: "other",
          title: "Not rewound",
          description: refusedWords.over,
        });
      },
      (err: unknown) => {
        unhide();
        throw err;
      },
    );
  };

  return (
    <>
      <Scroll
        own
        className="fc-ask-thread"
        ref={(el) => {
          scrollRef.current = el as HTMLDivElement | null;
        }}
      >
        {past.map((t) => (
          <PastThread key={t.key} messages={t.messages} parts={parts} />
        ))}
        {count > 0 ? (
          <div className="fc-ask-msgs">
            {current.map((m) => (
              <Message
                key={m.id}
                message={m}
                parts={parts}
                rewindable={canRewind}
                onRewind={rewindTo}
              />
            ))}
            {shownSending === null ? null : (
              <>
                <div className="fc-ask-me">{shownSending.text}</div>
                <div className="fc-ask-ai">
                  <Waiting />
                </div>
              </>
            )}
          </div>
        ) : null}
        {bottomSentinel}
      </Scroll>
      <div className="fc-ask-bottom">
        {suggestions.length > 0 && !busy && !full && unavailable === null ? (
          <div className="fc-ask-sugg">
            {suggestions.map((q) => (
              <button
                key={q}
                type="button"
                className="fc-ask-chip"
                onClick={() => send(q)}
              >
                {q}
              </button>
            ))}
          </div>
        ) : null}
        <form
          className="fc-ask-in"
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
        >
          <Input
            bare
            keep={transient(
              "a question about one card's turn: answering the card ends its thread",
            )}
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // In the field, Esc only leaves it: the thread stays open.
              if (e.key === "Escape") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            placeholder={
              unavailable ??
              (full
                ? "This thread is full: answer the card to start a new one"
                : `Ask about ${name}…`)
            }
            title={unavailable ?? undefined}
            disabled={full || unavailable !== null}
            autoComplete="off"
            aria-label="Your question"
          />
          <button
            type="submit"
            aria-label="Send"
            title={unavailable ?? undefined}
            // Dimmed only while a reply is written (or the thread is full, or
            // nothing can be asked here); an empty field's send does nothing.
            disabled={busy || full || unavailable !== null}
          >
            <Icon icon={sendIcon} />
          </button>
        </form>
      </div>
    </>
  );
}

/** An earlier thread of the card (the prototype's `.past`): folded to its first question, opened in place. */
function PastThread({
  messages,
  parts,
}: {
  messages: readonly AskMessageRow[];
  parts: FieldTypeParts | null;
}): ReactElement {
  const { open, triggerProps, contentProps } = useCollapsible();
  const boxRef = useRef<HTMLDivElement>(null);
  const first = messages.find((m) => m.role === "user");
  // Opening an earlier thread is the reader going to it: once it has opened,
  // its head is brought to the top of the thread. A navigation, so the thread's
  // stick-to-bottom parks there instead of following the content that grew.
  const reveal = () => {
    const box = boxRef.current;
    if (box)
      scrollChildIntoView(findScrollParent(box), box, { block: "start" });
  };
  return (
    <div ref={boxRef} className="fc-ask-past" data-open={open ? "" : undefined}>
      <button {...triggerProps}>
        <Icon icon={chevronIcon} />
        <span>{open ? "Earlier" : (first?.text ?? "Earlier")}</span>
        {formatRelativeTime(new Date(messages[0]!.createdAt))}
      </button>
      <FoldMotion {...contentProps} onOpened={reveal}>
        <div className="fc-ask-msgs">
          {messages.map((m) => (
            <Message
              key={m.id}
              message={m}
              parts={parts}
              rewindable={false}
              onRewind={noRewind}
            />
          ))}
        </div>
      </FoldMotion>
    </div>
  );
}

/** An earlier thread is never rewound. */
function noRewind(): void {
  throw new Error("flashcards ask: an earlier thread has no rewind");
}

/** Why a question was not asked, in words. */
const refusedWords = {
  busy: "The last reply is still being written.",
  full: "This thread is full: answer the card to start a new one.",
  over: "This card’s turn is over.",
} as const;

function Waiting(): ReactElement {
  return (
    <span className="fc-ask-wait" role="status" aria-label="Writing a reply">
      <i />
      <i />
      <i />
    </span>
  );
}

/** One message: the user's question (`.m-me`), or the agent's reply, its wait or its failure (`.m-ai`). */
function Message({
  message,
  parts,
  rewindable,
  onRewind,
}: {
  message: AskMessageRow;
  parts: FieldTypeParts | null;
  /** A question of the turn on screen: shown on hover, rewinds the thread to it. */
  rewindable: boolean;
  onRewind: (message: AskMessageRow) => void;
}): ReactElement {
  if (message.role === "user")
    return !rewindable ? (
      <div className="fc-ask-me">{message.text}</div>
    ) : (
      <div className={cn("fc-ask-me-row", hoverRevealGroup)}>
        <button
          type="button"
          className={cn("fc-ask-rewind", hoverRevealTarget)}
          aria-label="Rewind to this question"
          title="Rewind: remove this question and what follows, and edit it"
          onClick={() => onRewind(message)}
        >
          <Icon icon={rewindIcon} />
        </button>
        <div className="fc-ask-me">{message.text}</div>
      </div>
    );
  if (message.state === "pending")
    return (
      <div className="fc-ask-ai">
        <Waiting />
      </div>
    );
  if (message.state === "failed")
    return <FailedReply id={message.id} reason={message.text ?? "Failed."} />;
  if (message.reply === null)
    throw new Error(
      `flashcards ask ${message.id}: a written reply with no reply`,
    );
  return (
    <div className="fc-ask-ai">
      <Reply reply={message.reply} parts={parts} />
    </div>
  );
}

function FailedReply({
  id,
  reason,
}: {
  id: string;
  reason: string;
}): ReactElement {
  const retry = useEndpointMutation(retryReplyEndpoint);
  const toast = useToast();
  // A host without the computer: the failure is read, Retry says why it
  // cannot run.
  if (retry.kind === "unavailable")
    return (
      <div className="fc-ask-ai" data-failed="">
        <p role="alert">{reason}</p>
        <Button
          variant="link"
          className="fc-ask-retry"
          tooltip={retry.message}
          disabled
        >
          Retry
        </Button>
      </div>
    );
  // `not-failed`: written again elsewhere already (the live row shows it).
  const onRetry = async () => {
    const res = await retry.mutateAsync({ params: { messageId: id } });
    if (res.kind === "busy")
      toast({
        type: "flashcards-ask-refused",
        category: "other",
        title: "Not retried",
        description: refusedWords.busy,
      });
  };
  return (
    <div className="fc-ask-ai" data-failed="">
      <p role="alert">{reason}</p>
      <Button variant="link" className="fc-ask-retry" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

/** A written reply: its paragraphs (bold and italic drawn), bullets and the deck's rows. */
function Reply({
  reply,
  parts,
}: {
  reply: AskReply;
  parts: FieldTypeParts | null;
}): ReactElement {
  const Line = parts?.AskLine;
  return (
    <>
      {reply.blocks.map((b, i) => {
        if (b.type === "paragraph") return <p key={i}>{runs(b.text)}</p>;
        if (b.type === "bullets")
          return (
            <ul key={i}>
              {b.items.map((item, j) => (
                <li key={j}>{runs(item)}</li>
              ))}
            </ul>
          );
        return (
          <div key={i} className="fc-ask-lines">
            {b.lines.map((l, j) =>
              Line === undefined ? (
                <p key={j}>
                  <i>{l.text}</i> — {l.gloss}
                </p>
              ) : (
                <Line
                  key={j}
                  text={l.text}
                  gloss={l.gloss}
                  big={b.lines.length === 1}
                />
              ),
            )}
          </div>
        );
      })}
    </>
  );
}

function runs(text: string): ReactNode {
  return inlineRuns(text).map((r, i) =>
    r.mark === "bold" ? (
      <b key={i}>{r.text}</b>
    ) : r.mark === "italic" ? (
      <i key={i}>{r.text}</i>
    ) : (
      r.text
    ),
  );
}

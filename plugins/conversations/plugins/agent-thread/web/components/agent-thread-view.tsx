import { Fragment, useCallback, type ReactNode } from "react";
import {
  JumpToBottomButton,
  useStickyScroll,
} from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { Column } from "@plugins/primitives/plugins/css/plugins/column/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import {
  Fill,
  fillClasses,
} from "@plugins/primitives/plugins/css/plugins/fill/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  CollapsibleChevron,
  FoldMotion,
  useCollapsible,
  type CollapsibleContentBindProps,
  type UseCollapsiblePartsReturn,
} from "@plugins/primitives/plugins/collapsible/web";

/** The thread's two folding regions: the turns and the composer. */
const THREAD_PARTS = ["body", "composer"] as const;
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { growClass } from "@plugins/primitives/plugins/css/plugins/grow/web";
import { BouncingDots } from "@plugins/primitives/plugins/css/plugins/bouncing-dots/web";
import {
  StatusDot,
  type StatusDotPaint,
} from "@plugins/primitives/plugins/css/plugins/status-dot/web";
import { AgentProse } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/assistant-text/web";
import {
  UserMessageCard,
  UserMessageText,
} from "@plugins/conversations/plugins/conversation-view/plugins/user-message/web";
import { EventTurnCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/event-turn/web";
import { PromptComposerProvider } from "@plugins/conversations/plugins/conversation-view/web";
import type {
  AcceptedThreadResult,
  ThreadResult,
  ThreadResultDef,
  ThreadPrompt,
  ThreadState,
  ThreadTurn,
} from "../../core";
import { resultCountOf } from "../../core";
import { StepList } from "./step-list";
import { defaultResultWords, type ResultWords } from "./result-words";

export type { ResultWords } from "./result-words";

/** How a host draws one accepted result; `latest` is true in the newest turn. */
export type RenderThreadResult<D extends ThreadResultDef> = (
  result: AcceptedThreadResult<D>,
  ctx: { latest: boolean },
) => ReactNode;

/** What a host-drawn header reads: where the thread stands, and whose it is. */
export interface ThreadHeaderContext {
  conversationId: string;
  state: ThreadState;
  /** The newest turn's delivered results (as `resultWords` counts them). */
  resultCount: number;
}

/** A host's own header for the thread, drawn in place of the default one. */
export type RenderThreadHeader = (ctx: ThreadHeaderContext) => ReactNode;

/**
 * Who draws the thread's header. Either the default — the status (dot and
 * words) between the host's `title` and `headerAction` — or the host's own
 * `header`, which then owns the whole row (a floating card whose header is
 * its drag handle). Exclusive: a `header` takes no `title` or `headerAction`.
 */
export type ThreadHeaderOptions =
  | {
      header?: undefined;
      /** Leading in the header — who the thread is with ("✦ Sonnet"). */
      title?: ReactNode;
      /** Trailing in the header — the host's own control (a close). */
      headerAction?: ReactNode;
    }
  | { header: RenderThreadHeader; title?: never; headerAction?: never };

const STATE_DOT: Record<ThreadState, StatusDotPaint> = {
  working: { tone: "live", moving: true },
  waiting: { tone: "attention" },
  done: { tone: "success" },
  failed: { tone: "failed" },
  ended: { tone: "faint" },
};

function stateWords(
  state: ThreadState,
  resultCount: number,
  resultWords: ResultWords,
): string {
  switch (state) {
    case "working":
      return "Working…";
    case "waiting":
      return "Waiting for you";
    case "failed":
      return "Failed";
    case "ended":
      return "Ended";
    case "done":
      return resultCount === 0 ? "Done" : resultWords(resultCount);
  }
}

/** A thread that folds (`fold`): it remembers whether it is open under `keep`. */
export interface ThreadFold {
  /** The kept-state key the open state is remembered under (per thread). */
  keep: string;
}

function ThreadHeader({
  state,
  resultCount,
  resultWords,
  title,
  action,
  fold,
}: {
  state: ThreadState;
  resultCount: number;
  resultWords: ResultWords;
  title?: ReactNode;
  action?: ReactNode;
  /** The fold's state, when the thread folds: title and status are its trigger. */
  fold: Pick<
    UseCollapsiblePartsReturn<(typeof THREAD_PARTS)[number]>,
    "open" | "triggerProps"
  > | null;
}) {
  const status = (
    <>
      {title}
      <StatusDot {...STATE_DOT[state]} />
      <Fill as="span">
        <Text
          variant="label"
          tone={state === "failed" ? "destructive" : "default"}
        >
          {stateWords(state, resultCount, resultWords)}
        </Text>
      </Fill>
    </>
  );
  return (
    // eslint-disable-next-line rail/no-adhoc-band -- debt (task-1794239361-kagy27): a hand-rolled rule strip; move it onto its surface's header/footer or a Band
    <Line className="gap-sm border-b border-border px-md py-xs">
      {fold === null ? (
        status
      ) : (
        // The trigger is title and status only: the actions after it are
        // buttons of their own, never nested in it.
        <Line
          as="button"
          {...fold.triggerProps}
          className={cn(fillClasses("x"), "gap-sm text-left")}
        >
          <CollapsibleChevron
            open={fold.open}
            className={cn("size-4 text-muted-foreground", rigidClass())}
          />
          {status}
        </Line>
      )}
      {action}
    </Line>
  );
}

/**
 * What opened a turn — also a sent turn's echo, so the two match: the user's
 * message as a bubble on the right; an event the app delivered as the
 * transcript's own event card (`EventTurnCard`), never as the user's words.
 */
export function ThreadPromptView({
  prompt,
}: {
  prompt: Pick<ThreadPrompt, "kind" | "text">;
}) {
  if (prompt.kind === "event") return <EventTurnCard text={prompt.text} />;
  return (
    <Stack gap="none" align="end">
      <div className="max-w-[85%]">
        <UserMessageCard>
          <UserMessageText text={prompt.text} />
        </UserMessageCard>
      </div>
    </Stack>
  );
}

function InvalidResult({ result }: { result: ThreadResult }) {
  return (
    <Text as="div" variant="caption" tone="destructive">
      A {result.def.tool} result could not be read.
    </Text>
  );
}

function TurnView<D extends ThreadResultDef>({
  conversationId,
  turn,
  latest,
  working,
  renderResult,
  resultWords,
}: {
  conversationId: string;
  turn: ThreadTurn<D>;
  latest: boolean;
  /** The agent is working on this turn (not waiting on the user). */
  working: boolean;
  renderResult: RenderThreadResult<D>;
  resultWords: ResultWords;
}) {
  return (
    <Stack gap="sm">
      <ThreadPromptView prompt={turn.prompt} />
      <StepList turn={turn} resultWords={resultWords} />
      {turn.answer && (
        <AgentProse
          text={turn.answer.text}
          conversationId={conversationId}
          messageId={turn.answer.messageId}
          streaming={turn.answer.streaming}
        />
      )}
      {turn.results.map((result) => (
        <Fragment key={result.toolUseId}>
          {result.kind === "accepted" ? (
            renderResult(result as AcceptedThreadResult<D>, { latest })
          ) : (
            <InvalidResult result={result} />
          )}
        </Fragment>
      ))}
      {/* The agent is on this turn: said at its foot for the whole of it, as
          the transcript's activity line is — through the words it is
          writing too, so a stalled stream or the gap before a tool call
          lands never reads as a finished answer. */}
      {working && <BouncingDots />}
      {turn.state === "failed" && (
        <Text as="div" variant="caption" tone="destructive">
          The agent stopped without an answer — open the conversation to see
          what happened.
        </Text>
      )}
    </Stack>
  );
}

export type AgentThreadViewProps<D extends ThreadResultDef> =
  AgentThreadViewBaseProps<D> & ThreadHeaderOptions;

interface AgentThreadViewBaseProps<D extends ThreadResultDef> {
  /** The conversation the turns are folded from — the identity of their answers' active-data blocks. */
  conversationId: string;
  turns: readonly ThreadTurn<D>[];
  state: ThreadState;
  renderResult: RenderThreadResult<D>;
  /** How the header and the step lists count results; default "N results". */
  resultWords?: ResultWords;
  /** After the last turn, inside the scroller: a pending question, sent-turn echoes. */
  trailing?: ReactNode;
  /**
   * Pinned under the scroller. The thread's prompt: one that registers itself
   * (`useRegisterPromptComposer`, as `ThreadComposer` does) is what an answer's
   * `<go>` choices send through and insert into.
   */
  composer: ReactNode;
  /** Changing it re-follows the bottom — the user just sent a turn. */
  followKey?: string;
  /**
   * Fold the thread from its header: the title and status become the
   * trigger (open by default, remembered under `keep`); folded, the thread is
   * its one-line header with its live status, the turns and the composer not
   * drawn once the fold-away has run. A host header (`header`) is not folded:
   * it owns its own row.
   */
  fold?: ThreadFold;
  /**
   * How tall the thread is: `fill` (default) fills its container; `hug` sizes
   * to its content up to its PARENT element's max-height (inherited — the
   * host's frame sets a `max-h-*`), past which the turns scroll between the
   * header and the composer. For a floating card that grows with its thread.
   */
  height?: ThreadHeight;
}

/** See `AgentThreadViewBaseProps.height`. */
export type ThreadHeight = "fill" | "hug";

/**
 * An agent thread as drawn from its turns — the whole look, with every live
 * part (the composer, a pending question, the echoes) handed in. Fills its
 * container (or hugs it, `height="hug"`): header, the scrolling turns, the
 * composer.
 */
export function AgentThreadView<D extends ThreadResultDef>(
  props: AgentThreadViewProps<D>,
) {
  const {
    conversationId,
    turns,
    state,
    renderResult,
    resultWords = defaultResultWords,
    trailing,
    composer,
    followKey,
    height = "fill",
    fold,
  } = props;
  const headerOptions: ThreadHeaderOptions = props;
  // Always called (a hook); without `fold` it is never toggled, so it reads
  // open. Two regions under one trigger: the turns and the composer, each
  // folding with motion — both always rendered, never gated on `open`.
  const collapsible = useCollapsible({
    defaultOpen: true,
    parts: THREAD_PARTS,
    ...(fold === undefined ? {} : { keep: fold.keep }),
  });
  const folds = fold !== undefined && headerOptions.header === undefined;
  const { scrollRef, bottomSentinel, isFollowing, jumpToBottom } =
    useStickyScroll({ followKey });
  const attachScroll = useCallback(
    (node: HTMLElement | null) => {
      scrollRef.current = node as HTMLDivElement | null;
    },
    [scrollRef],
  );
  const last = turns.at(-1);
  const resultCount = resultCountOf(last?.results ?? []);

  return (
    // The answers above and the composer below share one prompt.
    <PromptComposerProvider>
      <Column
        {...(height === "hug"
          ? { fit: true, className: "max-h-[inherit]" }
          : { className: "h-full" })}
        header={
          headerOptions.header === undefined ? (
            <ThreadHeader
              state={state}
              resultCount={resultCount}
              resultWords={resultWords}
              title={headerOptions.title}
              action={headerOptions.headerAction}
              fold={folds ? collapsible : null}
            />
          ) : (
            headerOptions.header({ conversationId, state, resultCount })
          )
        }
        scrollBody={false}
        body={
          // The positioning host for the jump-to-bottom pin — and, when the
          // thread folds, the turns' region: a `FoldMotion` always rendered,
          // so a fold and an unfold both move.
          <ThreadBodyBox fold={folds ? collapsible.partProps("body") : null}>
            <Scroll axis="y" own ref={attachScroll} className="h-full">
              <Stack gap="lg" className="min-h-full p-md">
                {turns.length === 0 && trailing == null ? (
                  <Center className={growClass()}>
                    {state === "working" ? (
                      <BouncingDots />
                    ) : (
                      <Text variant="caption" tone="muted">
                        {state === "failed"
                          ? "The agent ended before it started."
                          : state === "ended"
                            ? "Ended before the agent said anything."
                            : "Nothing here yet."}
                      </Text>
                    )}
                  </Center>
                ) : (
                  turns.map((turn, i) => (
                    <TurnView
                      conversationId={conversationId}
                      key={`${turn.prompt.at}:${i}`}
                      turn={turn}
                      latest={i === turns.length - 1}
                      working={
                        i === turns.length - 1 &&
                        turn.state === "running" &&
                        state === "working"
                      }
                      renderResult={renderResult}
                      resultWords={resultWords}
                    />
                  ))
                )}
                {trailing}
              </Stack>
              {bottomSentinel}
            </Scroll>
            <JumpToBottomButton
              handle={{ isFollowing, jumpToBottom }}
              // eslint-disable-next-line layout/no-adhoc-layout -- corner pin on an external Button (self-renders null when hidden), as in TranscriptView
              className="absolute bottom-2 right-2 z-nav"
            />
          </ThreadBodyBox>
        }
        footer={
          folds ? (
            <FoldMotion {...collapsible.partProps("composer")}>
              {composer}
            </FoldMotion>
          ) : (
            composer
          )
        }
      />
    </PromptComposerProvider>
  );
}

/**
 * The thread's body box: the positioning host for the jump-to-bottom pin and,
 * when the thread folds, the region its header controls — a `FoldMotion` on
 * the collapsible's content bag, which carries the region's id (never copied
 * onto a box by hand).
 */
function ThreadBodyBox({
  fold,
  children,
}: {
  fold: CollapsibleContentBindProps | null;
  children: ReactNode;
}) {
  const className = "relative h-full min-h-0";
  return fold === null ? (
    <div className={className}>{children}</div>
  ) : (
    <FoldMotion {...fold} className={className}>
      {children}
    </FoldMotion>
  );
}

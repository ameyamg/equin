# agent-thread

The embedded conversation view: a conversation an app started on the user's
behalf, shown inside the app's own surface as a thread. Design: the equin
page "Embedded conversation view" (block-b8192e78-a010-421e-8443-c7d0ba327b3c).

A run is an ordinary conversation (launched under a scratch profile, in the
host's task category). There is no table of its own: the thread is a fold over
the live transcript, so it and the Agent Manager can never disagree.

## Results — `defineThreadResult({ tool, schema })` (core)

A result kind is an MCP tool the host's profile reserves plus the zod schema of
its input, declared once in the host's `core/`: the server registers the tool
with `schema` as its input schema (a bad payload goes back to the agent as the
tool's error), the web parses an accepted call's input with it. `tool` is the
tool's OWN name (`places_show_picks`) — calls are matched by it whatever MCP
server serves them (`mcp__<server>__<tool>`); a transcript name throws.

- `multiple` (default `false`): whether one turn keeps every accepted call of
  the kind (tasks filed — each its own result) or only the last (a revised set
  of picks replaces the earlier one).
- `output` (optional zod schema): what the tool hands BACK, for a card that
  needs something only the tool knows (the id of what it created). The handler
  answers `threadResultReply(def, output)` (core; the output as the result's
  one JSON text block, checked against the schema — so the schema must survive
  a JSON round trip); `groupThread` reads it back off the call's result into
  the accepted result's `output` (`undefined` for a kind declaring none).

## Turns — `groupThread(events, results, conversation)` (core, pure)

- A turn opens at each `user-text` of the transcript as rendered
  (`useVisibleEvents`) — or `event-turn`, an event the app delivered to the
  agent, which it answers like a message: `turn.prompt.kind` is `user` or
  `event`. The view draws a `user` prompt as the bubble and an `event` one as
  the transcript's own event card (`EventTurnCard`), never as the user's words
  — a sent turn's echo too (`ThreadPromptView`, by transcript-source's
  `turnLineKind`). The harness context before the first belongs to none.
- Each `tool-call` is a **step** (`running` / `done` / `error`) — unless it is a
  call of a result tool the tool **accepted**, which makes it a **result**
  (`accepted`, typed by its kind; or `invalid` when its input no longer parses
  under the schema — a state, never a guessed payload). A call the tool refused
  stays a step, drawn red. A call whose input — or, for a kind with an
  `output`, whose result — no longer parses is `invalid`. A later result of one
  kind replaces the earlier one in the same turn, unless the kind is
  `multiple`.
- `answer` is the turn's last non-blank assistant text, with the API message
  id that carried it (`messageId`, null when the line names none).
- Only the newest turn can be `running`: while the conversation is starting,
  working, or waiting on the user mid-turn (`waitingFor`). Every other turn is
  `done` with an answer or a result, `failed` with neither. A step still
  without a result in a turn that is over is `error` (stopped, or died).

`threadProgressOf` / `threadStateOf` (core) derive what a header or a host's
pill says: `working` / `waiting` (a question or menu) / `done` / `failed`, the
newest turn's finished steps, its running step, its accepted results, and
`unseen` — the newest answer or result is later than the row's `lastViewedAt`.

## Web

- `<AgentThread conversationId results renderResult placeholder? />` — the live
  thread; fills its container (the host owns the frame) — or, with
  `height="hug"`, is as tall as its content up to its parent element's
  max-height (inherited), past which the turns scroll between the header and
  the composer (a floating card; `Column fit` underneath; exhibits
  `agent-thread/hug-short` / `hug-long`). **The header** is
  either the default — `title`, the status (dot and words: Working… / Waiting
  for you / Done / "3 picks" / Failed / Ended), `OpenConversationButton`, then
  `headerAction` — or the host's own: `header={(ctx) => …}`
  (`ThreadHeaderContext`: `conversationId`, `state`, `resultCount`), which
  owns the whole row (the Ask equin card, whose header is its drag handle).
  Exclusive by type (`ThreadHeaderOptions`): a `header` takes no `title` /
  `headerAction`. A host header composes the exported pieces:
  `<OpenConversationButton conversationId />` (the
  Agent Manager link: the standard expand icon, "Open in Agent Manager") and
  `EndThreadButton`. Status is
  `useOptimisticConversationStatus`; `prepareTurn?: (text) => string` is the
  host's hook on every turn sent from the thread (Enter, a `<go>`'s ▶), called
  at the moment of sending: it returns the text that goes out — the words plus
  what the agent should hear with them (Ask equin's page, when it changed);
  the draft keeps the words alone. The composer's draft is the conversation's
  own prompt draft (`CONVERSATION_PROMPT_DRAFT_KEY`, shared with the Agent
  Manager and with Copy to draft); every turn goes through
  `useSendConversationTurn`; an ended conversation (`gone` / `done`) is resumed
  (`resumeConversationEndpoint`) and the turn sent once it is back; Stop while
  working (its rewound text goes back to the draft). A pending question mounts
  the `JsonlViewer.PendingPrompt` dispatch; sent turns show as
  `PendingTurnCard`s.
- **An answer renders like the transcript's assistant text**: `AgentProse`
  (assistant-text/web — the one body the transcript row uses too), so
  active-data blocks and inline tags draw in the thread, each block bound to
  its identity by the answer's `messageId` (`turn.answer`) — and **it streams
  the same way**: `AgentThread` reads the message the agent is writing
  through jsonl-viewer's `useStreamingStandIns` (the read the transcript's
  `StreamingMessage` makes) and hands it to `groupThread` as `writing`, so the
  running turn's answer is the text as far as it is written
  (`answer.streaming`), revealed steadily with the same fading edge until the
  transcript holds it. The bouncing dots sit at the foot of the turn the
  agent is working on for the whole of it (not while it waits on the user)
  — the transcript's activity line — streaming included, so a stalled
  stream or a tool call still being written never reads as a finished
  answer. Hosts reading `useThread*` (a pill) see finished
  answers only.
  `AgentThreadView` mounts a `PromptComposerProvider` over answers and
  composer, and `ThreadComposer` registers as its prompt
  (`useRegisterPromptComposer`): a `<go>`'s ▶ sends the choice down the
  composer's own send path (resume-then-send for an ended conversation), its
  text inserts at the editor's caret, and `canSend` is the composer's own gate.
- `<EndThreadButton conversationId onEnded? />` — **End** (×), the UI's
  `exit_clean` and the host's one way to put the thread away: an icon button
  that sends this plugin's `POST /api/conversations/:id/end-thread`
  (`useEndThread`, through tasks-core's `conversationCloser`). The machine
  half's `endThread(conversation, ending)` settles the task as `exit_clean` does
  (drop-and-exit's `settleTaskOnExit` with a `thread-ended` close: a scratch run has
  nothing to land, so the attempt records a finished run and the task reads
  `done` — never dropped, the host's link to it kept), then closes the
  conversation and stops its agent. A reply resumes it: the finished run's
  `nothing-to-land` row goes on resume, so the task reads `in_progress` again.
  `ending` says who ended it — `{ by: "user" }` (the ×'s endpoint) or
  `{ by: "host", why }` — and the delivery's note says so
  (drop-and-exit's `deliveryNote`), never "Closed with exit_clean".
  `endThread` is also what a host's backend calls to end a thread on its own
  (decisions/ask, when its decision closes). `onEnded` runs once the server
  holds it. The thread reads closed at click (the close is predicted on every
  read). Always shown: pending until the row is in; once the conversation is
  `done` / `gone` / deleted a click only calls `onEnded` — or, for a host
  without `onEnded` (one that keeps the ended thread drawn, "Ended"), it is
  disabled ("Ended — reply to resume"). A failure is a toast, and the thread
  is back as it was. The host places it (the thread's `headerAction`,
  typically) and clears its own selection in `onEnded`.
- **Ended is not Done.** A closed conversation (`done`) is the thread state
  `ended` ("Ended", a faint dot) whatever its last turn was; `done` ("Done",
  green) is an idle agent that finished a turn and is still there
  (`threadStateOf`).
- `fold: { keep }` (`AgentThread`, `AgentThreadView`) — the default header
  folds the thread: its title and status are the trigger
  (`useCollapsible({ defaultOpen: true, keep })`, a chevron before them;
  `headerAction` stays a button of its own beside it, never nested); folded,
  the thread is that one line with its live status. The turns and the
  composer are the fold's two `parts`, each a `FoldMotion` always rendered,
  so they fold away and back with motion (and are not drawn once folded). A
  host `header` is never folded.
- `AgentThreadView` — the same look over given turns, every live part handed
  in. The exhibits render it.
- `AgentThreadSlots.StepLabel` — dispatch on the tool's own name; the host
  labels its tools. This plugin labels the common built-ins (Read, Write, Edit,
  Bash, WebSearch, WebFetch, Grep, Glob, ToolSearch, TodoWrite,
  AskUserQuestion, Agent/Task); the fallback is the tool name and a one-line
  input summary. `<StepLabel step>` renders one for a host's own surface.
- `useThreadTurns` / `useThreadProgress` / `useLatestResult` — the same fold for
  a host's other surfaces (the pill, map pins). Each is a `ResourceResult`
  (loading until the row and the transcript are in; a ready `null` when no such
  conversation exists).

## Starting and restoring runs

- `useStartThread({ profile, categoryId, model }).start({ title, prompt, input })`
  — files a task under the host's category and launches it now (`launchTask`)
  with the workspace option set to the host's scratch profile and the model on
  the auto-start option; nothing opens. Answers the `MachineResult` with the
  conversation id. A thread agent's profile should not list `exit_clean`: the
  agent ends its turn instead, so the user can keep replying.
- `threadRuns` (core) / `useThreadRuns(profile)` (web) — the recent
  conversations launched under a scratch profile, newest first (default 20,
  max 100), for a host to restore its latest run after a reload. The profile
  is read from `attempts.workspace`; no index backs that filter yet.

### Marking viewed

`AgentThread` calls `useMarkConversationViewed` only while the thread is on
screen (page visible) AND has an answer or result newer than `lastViewedAt`.
The hook does two things: stamps `lastViewedAt` (which also resets the idle
hibernation timer) and, when the row's `hibernatedAt` is set, transparently
resumes the conversation (a desktop-only endpoint). The
"only when unseen" gate keeps a host that restores its latest run on load from
waking a hibernated agent with nothing new to show. A refused resume is a toast.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Agent thread: the embedded conversation view apps host for the background agents they start — <AgentThread> (user bubbles, the agent's tool calls as a live step list labelled through the AgentThreadSlots.StepLabel dispatch, its answer, the host's own result cards, a composer that resumes an ended conversation), EndThreadButton (End ×: close the conversation and settle its task done as exit_clean does — a reply resumes it; always there, so an ended thread still closes), an optional header fold (fold: { keep }), the hooks a host's other surfaces read (useThreadTurns, useThreadProgress, useLatestResult), generic step labels for the common built-in tools, and useThreadRuns (a host's recent runs under its scratch profile). Serves `agent-thread.runs` — the recent conversations launched in a scratch workspace, newest first, filterable by profile — over `_conversations` with the attempt joined (routed: a conversation write refills its own row).
- Web:
  - Slots: `AgentThreadSlots.StepLabel`
  - Slot contributors:
    - `AgentThreadSlots.StepLabel` ← `apps.places.places-map`
    - `AgentThreadSlots.StepLabel` ← `conversations.agent-thread`
  - Contributes:
    - `AgentThreadSlots.StepLabel` "Read" → `PathStepLabel`
    - `AgentThreadSlots.StepLabel` "Write" → `PathStepLabel`
    - `AgentThreadSlots.StepLabel` "Edit" → `PathStepLabel`
    - `AgentThreadSlots.StepLabel` "Bash" → `BashStepLabel`
    - `AgentThreadSlots.StepLabel` "WebSearch" → `WebSearchStepLabel`
    - `AgentThreadSlots.StepLabel` "WebFetch" → `WebFetchStepLabel`
    - `AgentThreadSlots.StepLabel` "Grep" → `GrepStepLabel`
    - `AgentThreadSlots.StepLabel` "Glob" → `GlobStepLabel`
    - `AgentThreadSlots.StepLabel` "ToolSearch" → `ToolSearchStepLabel`
    - `AgentThreadSlots.StepLabel` "TodoWrite" → `TodoWriteStepLabel`
    - `AgentThreadSlots.StepLabel` "AskUserQuestion" → `AskUserQuestionStepLabel`
    - `AgentThreadSlots.StepLabel` "^(Agent|Task)$" → `AgentStepLabel`
  - Uses: 80 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `conversations/conversation-view/pending-turn` ×10
    - `network/live/live-state` ×7
    - `primitives/collapsible` ×5
    - `conversations/conversation-view/jsonl-viewer` ×4
    - `conversations/conversation-view` ×4
    - `infra/endpoints` ×4
    - `conversations/conversation-view/user-message` ×2
    - `primitives/css/fill` ×2
    - `primitives/css/status-dot` ×2
    - `primitives/css/ui-kit` ×2
    - `primitives/kept-state` ×2
    - `primitives/latest-ref` ×2
    - `primitives/slot-render` ×2
    - `primitives/text-editor` ×2
    - `shell/notifications` ×2
    - `tasks/tasks-core` ×2
    - `conversations/conversation-view/jsonl-viewer/assistant-text.AgentProse`
    - `conversations/conversation-view/jsonl-viewer/event-turn.EventTurnCard`
    - `conversations/conversation-view/jsonl-viewer/tool-call.ToolNameLabel`
    - `conversations/hibernation.useMarkConversationViewed`
    - `conversations.useConversation`
    - `network/live.useLive`
    - `primitives/css/bouncing-dots.BouncingDots`
    - `primitives/css/center.Center`
    - `primitives/css/column.Column`
    - `primitives/css/grow.growClass`
    - `primitives/css/line.Line`
    - `primitives/css/rigid.rigidClass`
    - `primitives/css/scroll.Scroll`
    - `primitives/css/spacing.Stack`
    - `primitives/css/spinner.Spinner`
    - `primitives/css/text.Text`
    - `primitives/dom/auto-scroll/jump-button.JumpToBottomButton`
    - `primitives/dom/auto-scroll.useStickyScroll`
    - `primitives/dom/in-view.useInView`
    - `primitives/icon-button.IconButton`
    - `primitives/launch.useTaskLaunch`
    - `primitives/link-gesture.linkProps`
    - `primitives/loading.Loading`
    - `primitives/pane.useOpenPane`
    - `primitives/text-editor/inline-chip.draftFromSentTurn`
    - `ui/icons.Icon`
  - Exports (types):
    - `AgentThreadProps`
    - `AgentThreadViewProps`
    - `EndThreadButtonProps`
    - `OpenConversationButtonProps`
    - `RenderThreadHeader`
    - `RenderThreadResult`
    - `ResultWords`
    - `StartThreadOptions`
    - `StartThreadRequest`
    - `StartThreadResult`
    - `StepLabelContribution`
    - `StepLabelProps`
    - `ThreadFold`
    - `ThreadHeaderContext`
    - `ThreadHeaderOptions`
    - `ThreadSnapshot`
  - Exports (values):
    - `AgentThread`
    - `AgentThreadSlots`
    - `AgentThreadView`
    - `EndThreadButton`
    - `OpenConversationButton`
    - `StepLabel`
    - `useLatestResult`
    - `useStartThread`
    - `useThread`
    - `useThreadProgress`
    - `useThreadRuns`
    - `useThreadTurns`
- Server:
  - Contributes:
    - `resource.declare` "agent-thread.runs"
    - `resource.declare` "agent-thread.runs:groups"
    - `resource.declare` "agent-thread.runs:rows"
  - Uses:
    - `network/live.serveCollection`
    - `network/live.ServeCollectionOptions`
    - `tasks/tasks-core._attempts`
    - `tasks/tasks-core._conversations`
  - Resources:
    - `agent-thread.runs` (keyed, window)
    - `agent-thread.runs:groups` (push)
    - `agent-thread.runs:rows` (keyed, point)
- Machine:
  - Uses: `infra/endpoints.implementMachine`
  - Exports (types): `ThreadEnding`
  - Exports (values): `endThread`
- Core:
  - Uses:
    - `conversations/conversation-view/jsonl-viewer/tool-call.ToolCallEvent`
    - `conversations/conversation-view/jsonl-viewer/tool-call.toolName`
    - `fields/text/config.textField`
    - `network/live.liveCollection`
    - `network/live.LiveRowsCollection`
    - `tasks/tasks-core.conversationsEntityRef`
  - Exports (types):
    - `AcceptedThreadResult`
    - `ProgressConversation`
    - `ThreadConversation`
    - `ThreadProgress`
    - `ThreadPrompt`
    - `ThreadResult`
    - `ThreadResultDef`
    - `ThreadResultOutput`
    - `ThreadResultPayload`
    - `ThreadRun`
    - `ThreadState`
    - `ThreadStep`
    - `ThreadStepState`
    - `ThreadTurn`
    - `ThreadTurnState`
  - Exports (values):
    - `defineThreadResult`
    - `groupThread`
    - `latestOutputAt`
    - `latestResultOf`
    - `resultCountOf`
    - `THREAD_RUNS_DEFAULT_LIMIT`
    - `threadProgressOf`
    - `threadResultReply`
    - `threadRuns`
    - `threadStateOf`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/color-palette --border`
    - `ui/tokens/color-palette --destructive`
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/density --space-md`
    - `ui/tokens/density --space-sm`
    - `ui/tokens/density --space-xs`
    - `ui/tokens/shape --spacing`
  - Imported by:
    - `apps/image-studio/canvas`
    - `apps/image-studio/thread`
    - `apps/places/ask`
    - `apps/places/places-map`
    - `apps/sonata/transcription`
    - `hints/ask`
    - `tasks/decisions/ask`
- Exemptions:
  - Exempts itself from: `react-compiler:no-silent-skips` — `web/components/agent-thread.tsx`, `web/internal/use-thread.ts` (debt)
- Shared:
  - Exports (values): `endThread`
- Sub-plugins:
  - **`thread-host`** — The exposed `sideChatOf` field ("Side chat of") of every list whose rows reach a task: the plugin hosting a side chat's thread, empty for an ordinary agent. The sidebar Queue opens filtered to `is…

<!-- AUTOGENERATED:END -->

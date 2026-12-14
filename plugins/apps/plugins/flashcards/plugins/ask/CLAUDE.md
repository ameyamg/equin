# ask

Ask an agent about a card: once a card's answer is shown, a thread beside it
in the round's side pane. Design: prototype `proto-1796941087-qzib19`, scenes
`ask-open`, `ask-toki`, `ask-ml`, `ask-past`, `ask-dot`.

## A thread is the card's turn

`flashcards_ask_messages` holds every question and reply. A thread is the
card's turn in a round — (`roundId`, `turn`: the round's answer seq the card
was asked at) — so answering the card ends the thread (the round closes the
pane) and the card's next turn, in this round after a miss or in a later
one, starts a new one. Closing and reopening before answering keeps it (and
so does a reload). The other threads of the card are its earlier ones:
folded rows inside the thread, and the accent dot on its bubble
(`AskButton`). They are reachable only from their own card.

Bounds: a thread holds `ASK_QUESTIONS_PER_THREAD` (20) questions, then its
field closes; a card keeps `ASK_THREADS_PER_CARD` (10) threads, the oldest
dropped when a new one starts. The agent sees the thread's last
`ASK_CONTEXT_EXCHANGES` (8) exchanges.

## The reply

`POST /api/flashcards/rounds/:roundId/ask` works in one transaction holding
the round's row (the lock the answer endpoint takes, so the turn cannot end
meanwhile) and the card's (the thread cap is per card): the turn is checked
against the round's queue replayed from its answers (`over` when the card is
not its head at that seq — a stale tab), then the question is stored with
how the user last answered the card (`lastAnswer`: `lastAnswerOf` — missed
earlier in the round, new, wrong last time, or shaky / right and how long it rested)
and a `pending` reply (`busy` while one is pending, `full` past the bound),
and `flashcards.ask-reply` is enqueued in the same transaction (keyed by the
reply, one attempt), so a pending reply always has its job. The job makes
one Sonnet call (`runClaudePrint` with a zod `output`): the card as its kind
tells it (`kind.ask.card`, both sides), the question's `lastAnswer` (as it
was when asked, even if the card is answered while the reply is written),
the thread so far and the question. The answer is blocks — `paragraph` (`**bold**`,
`*italic*`), `bullets`, and `lines` only when the kind draws rows
(`kind.ask.lines`) — stored as `reply`. Not streamed: three dots while it is
written. A failure is written on the reply (`failed`, `text` says why — the
Claude usage limit is said at once, not waited out) and shown with Retry
(`POST /api/flashcards/ask/:messageId/retry`, under the round's lock like an
ask: `busy` while another reply of its thread is pending); anything unexpected throws
(reported) and `onDead` writes it.

## Rewind

Hovering a question of the turn on screen shows a rewind button: the
question and every message after it in its thread are deleted
(`POST /api/flashcards/ask/:messageId/rewind`, under the round's lock like an
ask; `over` once the turn is over, so an earlier thread is never rewritten),
and the question goes back into the field to be edited and asked again. The
web hides the rewound messages at once. A reply still being written is
rewound too: its job finds its row gone and writes nothing. Not offered while a
question is being sent, nor on a host without the computer.

## Desktop only

Both endpoints are `needsMachine` ("Asking about a card"): the reply is a
Claude call, which needs the computer. So the plugin splits in two: `server/`
holds what any host serves — the table, the live `flashcards.ask-messages`
read and the `fcask` id kind — and `machine/` holds the handlers
(`implementMachine`), the `flashcards.ask-reply` job and the model call
(`reply.ts`). On a host without the computer (the website's demo, the
portable server in a Web Worker) the threads still read, and the web draws
asking as unavailable: `AskButton` is faint and inert (`aria-disabled`), its
title the unavailable sentence (`useMachineAvailability`); if the thread is
opened anyway (the round's `A` key), its field is disabled with that
sentence as its placeholder, no suggestions are offered, and a failed
reply's Retry is disabled with it as its tooltip (the mutation's
`unavailable` arm).

## What a deck gives

All optional, through the deck's fields (`ask` in `DeckFields`, decks), so
the round names no field type:

- `ask.name` (the head and the placeholder) and `ask.line` (the strip) —
  field ids, both defaulting to the deck's `summary`; `ask.glyph` (a field
  drawn before the name, at `glyph` size); `ask.suggestions` (a field whose
  type's `askSuggestions` reads questions off its value; default
  `GENERIC_ASK_SUGGESTIONS`); `ask.lines: { what, type }` (rows the agent
  may answer, each drawn by that field type's web `AskLine`, `big` when it
  stands alone); `ask.guidance`. The agent is given the card's every filled
  field, by label.

Toki Pona: word / sentence suggestions, rows of sentences in sitelen pona
with their words, English and a play button.

## Web

`AskThread` (the pane's content; `/` focuses the field, Esc in the field
only leaves it) and `AskButton`. The round owns the pane, the `A` key, and
closing the thread on an answer. Suggestions: four on an empty thread, two
after a reply, never one already asked on this card; hidden while a reply is
written. One ending in "…" fills the field to finish. `barBand`: the head is
the floating action bar's band (solo surface), so the bar never covers the
close button.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Ask an agent about a card, web half: AskButton — the faint chat bubble in a revealed card's corner (an accent dot when the card was asked about on an earlier turn) — and AskThread, the thread the round's side pane holds: the card's glyph and name, a strip with the card and how the user last answered it, earlier threads folded (open in place), this turn's messages (the agent's replies as paragraphs, bullets and the kind's own rows, three dots while one is written, a failure said with Retry), suggestions fitted to the card by its kind (four, two after a reply, never one asked already; one ending in … fills the field) and the field (/ focuses it, Esc leaves it). Where asking is unavailable (a host without the computer: the website's demo) the bubble, the field and Retry are drawn disabled with the reason. Ask an agent about a card, the record: flashcards_ask_messages (a card's threads — one per turn of the card in a round, so answering the card ends its thread — each question and the agent's reply: pending, done, or failed with why), served live per card as flashcards.ask-messages, and the fcask id kind. Portable: a host without the computer (the website's demo) still reads the threads; asking and the reply are the machine half's.
- Web:
  - Contributes: `IdKinds.Kind` "fcask"
  - Uses: 26 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `apps/flashcards/decks` ×4
    - `primitives/css/ui-kit` ×3
    - `primitives/dom/auto-scroll` ×3
    - `infra/endpoints` ×2
    - `primitives/collapsible` ×2
    - `primitives/hover-reveal` ×2
    - `ids.IdKinds`
    - `network/live/live-state.ResourceErrorInline`
    - `network/live.useLive`
    - `primitives/css/scroll.Scroll`
    - `primitives/dom/scroll-reveal.focusElement`
    - `primitives/loading.Loading`
    - `primitives/relative-time.formatRelativeTime`
    - `primitives/shortcuts.useSurfaceShortcuts`
    - `shell/notifications.useToast`
    - `ui/icons.Icon`
  - Exports (types):
    - `AskCard`
    - `Turn`
  - Exports (values):
    - `AskButton`
    - `AskThread`
- Server:
  - Contributes:
    - `ids.kind` "fcask"
    - `resource.declare` "flashcards.ask-messages"
    - `resource.declare` "flashcards.ask-messages:rows"
  - Uses:
    - `apps/flashcards/decks._flashcardsCards`
    - `apps/flashcards/decks._flashcardsDecks`
    - `apps/flashcards/memory._flashcardsRounds`
    - `ids.IdKinds`
    - `infra/entities.defaultNow`
    - `infra/entities.defineEntity`
    - `network/live.serveCollection`
  - DB schema: `plugins/apps/plugins/flashcards/plugins/ask/server/internal/tables.ts`
  - Exports (values): `_flashcardsAskMessages`
  - Resources:
    - `flashcards.ask-messages` (keyed)
    - `flashcards.ask-messages:rows` (keyed, point)
- Machine:
  - Uses: `infra/endpoints.implementMachine`
  - Register: `defineJob('flashcards.ask-reply')`
  - Routes:
    - `POST /api/flashcards/rounds/:roundId/ask`
    - `POST /api/flashcards/ask/:messageId/retry`
    - `POST /api/flashcards/ask/:messageId/rewind`
- Core:
  - Uses:
    - `apps/flashcards/decks.cardIdKind`
    - `apps/flashcards/decks.deckIdKind`
    - `apps/flashcards/memory.Memory`
    - `apps/flashcards/memory.restLabel`
    - `apps/flashcards/memory.roundIdKind`
    - `fields.nullable`
    - `fields/date/config.dateField`
    - `fields/int/config.intField`
    - `fields/json/config.jsonField`
    - `fields/text/config.enumTextField`
    - `fields/text/config.textField`
    - `ids.defineIdKind`
    - `ids.idKindField`
    - `ids.IdOf`
    - `infra/endpoints.defineEndpoint`
    - `infra/entities.entityRef`
    - `network/live.liveCollection`
    - `packages/list-bound.cappedList`
  - Exports (types):
    - `AskMessageId`
    - `AskReply`
    - `AskRole`
    - `AskState`
    - `InlineRun`
    - `LastAnswer`
    - `ReplyBlock`
  - Exports (values):
    - `ASK_CONTEXT_EXCHANGES`
    - `ASK_MESSAGES_PER_CARD_MAX`
    - `ASK_QUESTIONS_PER_THREAD`
    - `ASK_ROLES`
    - `ASK_STATES`
    - `ASK_THREADS_PER_CARD`
    - `askCardEndpoint`
    - `askMessageFields`
    - `askMessageIdKind`
    - `askMessagesEntityRef`
    - `AskReplySchema`
    - `flashcardsAskMessages`
    - `inlineRuns`
    - `lastAnswerOf`
    - `lastAnswerWords`
    - `QUESTION_MAX_CHARS`
    - `replySchemaFor`
    - `replyText`
    - `retryReplyEndpoint`
    - `rewindThreadEndpoint`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/color-palette --background`
    - `ui/tokens/color-palette --border`
    - `ui/tokens/color-palette --card`
    - `ui/tokens/color-palette --destructive`
    - `ui/tokens/color-palette --foreground`
    - `ui/tokens/color-palette --muted`
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/color-palette --primary`
    - `ui/tokens/color-palette --success`
    - `ui/tokens/color-palette --warning`
    - `ui/tokens/font-family --font-serif`
  - Imported by: `apps/flashcards/round`
  - Endpoint callers:
    - `generate`
    - `presets`
- Exemptions:
  - Exempts itself from: `surface-parts:no-spacing-in-feature-css` — `web/components/ask.css` (local-part)

<!-- AUTOGENERATED:END -->

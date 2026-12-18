# Voice mode: starting a conversation by voice from Home

Task: task-1797550055-9vngvy (asked by the user in conv-1797528355-9ejgpv:
"I cannot start a conversation in voice mode. Why?"). Builds on
`research/2026-12-17-conversations-voice-mode.md` and stage 5
(`research/2026-12-18-conversations-voice-mode-interruptions.md`).

## Context

Voice mode lives in a conversation's takeover (`Conversation.PromptTakeover`):
its sessions (voice + ear) are React state of that conversation's pane, and its
entry is the wave in that conversation's prompt box. Home's composer
(agent-manager/welcome, a `ComposerField`) has the dictation mic only. The user
wants one press on Home: speak, the task is created with those words (sent as a
spoken turn), the conversation opens with voice mode on, the reply is spoken —
and no word lost or doubled while the task and its agent are created.

## Facts this rests on

- The microphone (`getUserMedia`) needs permission, not a gesture. Playback
  needs the page's **sticky activation**, which a press on Home gives the whole
  document; the in-app navigation to the conversation keeps the document. The
  takeover already starts its voice in an effect once set up (`use-voice-mode.ts`
  "Sticky activation lets the page play by then").
- Home's pane is replaced by the conversation on launch (`openMode: "root"`), so
  anything Home mounts dies at the navigation. A `Core.Root` (scope page)
  component does not.
- A new task's agent starts in seconds; a turn sent meanwhile is held by the
  turn ledger and delivered when the agent is ready.
- `setConversationEffort` answers `not-running` before the agent process exists,
  and the takeover asks once, at turn-on: a launched conversation keeps its
  launch effort forever.

## Design

### 1. The voice start: a page-level ear that outlives Home

`voice-mode/web/internal/voice-start-store.ts` (module store, one start per page
— one microphone) + `VoiceStartHost` (`Core.Root`, scope page) holding the ear.

- The host runs the existing `useVoiceListening` (nothing plays: `voicing`
  false), so a turn's end is the same `listen` reducer — pause, settle, held on a
  filler, sent after `HELD_PAUSE_MS`.
- What happens to each heard turn is the **pure reducer** `core/voice-start.ts`
  (`voiceStart(state, event) → { state, action }`):
  - `hearing` → first `turn` → action `launch(words)`, phase `launching`.
  - `launching` / `opened`: further turns are queued (`later`), never launched.
  - `launched(conversationId)` → `opened`; `launch-failed` → `failed` (words
    kept, shown, can go to the draft); `not-started` (run pill Off) → `ended`.
  - `opened` + the conversation's ear ready + the start ear **quiet** (no turn
    being heard or held) → action `hand-over(conversationId, later)`, phase
    `ended`. A turn in progress delays the hand-over until it ends (then it is in
    `later`), so nothing is cut in two.
  - `cancel` (End, Type instead, Home left before the launch) → `ended`.
- The host renders the first turn as a spoken turn (`formatSpokenTurn` with the
  Voice mode note, the preferred voice) and calls the launch the Home press
  registered; the task's title is derived from the words alone.
- On launch: `turnOnVoiceMode(conversationId)` (voice mode on, the surface in
  the prompt's place) before the pane mounts.

### 2. The conversation side: a deferred ear, then the hand-over

- `useVoiceListening({ deferred })`: while the start host still holds the ear
  for this conversation, the takeover's ear opens (so no start-up gap) but every
  word, voice frame and draft is ignored. When `deferred` turns false it
  `settle()`s and drops everything that settle returns (what it heard before
  the hand-over — the start ear already has it), then listens for real.
- The takeover tells the store its ear is listening (`voiceStartEarReady`); the
  store's hand-over gives it `later`: each sent through the takeover's own send
  path (note, delivery), in order, once.
- While deferred, the surface shows the start ear's words (phase, heard).

### 3. Home

- `VoiceStartButton` (exported from voice-mode/web): the wave, in the composer's
  `barEnd`, so it sits beside the mic exactly as in the conversation's prompt
  box. The press registers the launch (`launch(prompt, title words)` — Home's
  own `useTaskLaunch` with the bar's picked options) and opens the ear.
- `VoiceStartSurface`: drawn by Home in the composer's place while the start is
  live — the voice surface's look (wave, who, words): Listening / You / held dots
  / Starting the agent, with Type instead (the words heard go to Home's draft)
  and End. First use: the same setup rows as in a conversation (dictation and
  the voice — both, since the reply is spoken), `VoiceSetup` made to take the
  setups rather than a whole `VoiceMode`.
- Home unmounting before the launch cancels the start (no invisible open mic).

### 4. Thinking level

`useVoiceEffort` re-asks `low` when the conversation's status changes after a
`not-running` answer, so a conversation whose agent was not up at turn-on (a
Home start, a hibernated conversation resumed by the turn) thinks low from its
next request on. The first reply of a Home start runs at the effort picked on
Home's pills (the launch's own option, visible there) — said in the report.

### Timings (voice-mode log channel)

The store keeps when the first turn's voice ended. Logged: end of speech →
launch asked, → task exists (launch answered), → the conversation's first
spoken word (the takeover's first `onStarted` for a Home-started conversation).

## Not covered

The Wish popover and the menu bar launch fire-and-forget (no conversation
opens), so there is no takeover to hand the ear to: they would need voice mode
to run without the conversation's pane (the sessions page-level, keyed by
conversation) — reported as the follow-up shape, not built.

## Verification

- Pure tests: `core/voice-start.test.ts` (no turn launched twice; turns during
  launching queued once, in order; hand-over only when quiet and ready; cancel;
  failure keeps the words).
- `e2e/home-start.ts`: from `/agents`, press the wave; scripted microphone with
  the speech host stubbed (default) or a WAV through the real engines
  (`--wav`): the task's first turn is the words with the note, a second turn
  said during the launch is sent once, the conversation opens with the voice
  surface, the reply reaches `say` (stub) / is spoken (real). Prints the timings.
- Before/after on Home (idle with the wave, listening in place).

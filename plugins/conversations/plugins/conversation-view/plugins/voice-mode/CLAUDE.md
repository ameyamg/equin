# voice-mode

Voice mode on a conversation — stages 3 (replies are heard), 4 (the user
talks) and 5 (the user talks over the agent,
`research/2026-12-18-conversations-voice-mode-interruptions.md`) of `research/2026-12-17-conversations-voice-mode.md`. The speech host,
its voices, dictation and playback are `media/speech`'s.

## How it reads a reply

- **Source**: `conversationPartialMessage` (the main agent's streaming
  message, `null` when nothing streams). The pure reader
  (`core/reader.ts`) walks it: per text block, `speakableSentences(text,
  { closed })` minus the count already said; thinking and tool calls are
  never said.
- **What is never said**: the value on screen when the voice opened (held,
  `startReading`), and any message read or lost before (`passed`, capped).
- **A lost tail**: the value going `null` or to another message while a text
  block was still open (an interrupt, a restart) — what was not said is
  marked "Not read aloud" in the transcript and on the surface, never
  silently skipped.
- **Transcript**: the reply being read is bright up to the word being said,
  the rest faint (a CSS highlight painted by `assistant-text` from
  `setReadAloud` marks; the words heard are the sentences played plus the
  share of the one playing).
- **A question** the agent holds open (AskUserQuestion, read from
  `question-relay`'s `pendingQuestions`) is said once per tool call: the
  question, then its option labels (`core/question-speech.ts`). The answer
  is an ordinary spoken turn.

## How it hears a turn

- The microphone opens with the voice (Parakeet, `LISTEN_ENGINE`), in the
  same press (`use-voice-listening.ts`).
- **The end of a turn is the pure `listen` reducer** (`core/turn-end.ts`):
  a pause of `END_OF_TURN_PAUSE_MS` with no voice (the speech session's
  `onVoice`: `media/speech`'s voice gate) asks the engine to `settle`
  (its draft decoded to the end), and the settled text is sent —
  unless it ends on a filler or a word that leaves the sentence open
  (`UNFINISHED_ENDINGS`, per language, all checked: the engine names no
  language), which is held, drawn with dots, until the user goes on or
  stays silent `HELD_PAUSE_MS` (3 s), then sent. The pause is never read
  off the text: the engine's draft trails the voice by a second or two.

- The surface's mute is the **microphone's** mute (the same silence).
- **The sent turn** is the words plus a `<voice-mode language="…">` token
  (`core/spoken-turn.ts`) carrying the note: Settings → Config → Voice mode
  → Instructions (`voiceModeConfig`, a prompt field; its variables
  `{{language}}` and `{{voiceGender}}` are the voice's). The transcript
  draws the token as a small "Spoken" chip (`InlineChip.Tag`). The chip is
  `sentOnly`: a Stop that hands the turn back to the draft drops it
  (`draftFromSentTurn`), so a later typed turn never carries it.
- **Thinking**: while voice mode is on the agent thinks `low`, set live
  (`useVoiceEffort` → `setConversationEffort`); off, back to its launch
  level (`as-launched`, ultracode kept). An agent started before the runtime
  could do it answers `unsupported` and keeps its level.

## Talking over the voice (stage 5)

- **The microphone is never muted for the voice.** Chrome's echo
  cancellation (`getUserMedia` `echoCancellation`) removes what the page
  plays: measured 2026-12-18 on a MacBook Pro's own speakers and mic, the
  engine transcribed none of the agent's words with it on and the whole
  reply with it off (2 runs; indicative). What leaks is judged by its
  words, never by a level tuned to a room.
- **The pure `bargeIn` reducer** (`core/barge-in.ts`) judges what is heard
  while the voice plays (`classifyOverlap`): words the engine makes up from
  near-silence or with no voiced frame under them → noise; the sentences
  being said, heard back (ordered word pairs, `ECHO_SHARE`) → echo;
  `BACKCHANNELS` only ("mm-hmm", "yeah", "ouais") → the voice ducks
  (`useSpeakSession().duck`), never stops; `STOP_PHRASES` alone → stop;
  two words or more of anything else → **cut**. A cut stops the voice at
  once (`use-voice-mode.ts` `cutIn`, logged with the time from the user's
  first voiced frame), never says the rest of that reply (`passReading`),
  and hands the words to `listen` (`cut-in`): they start the user's turn.
  An echo run they start with is left out (`judgeOverlap`), and out of the
  engine's later drafts of the same stretch too (`withoutEchoPrefix`).
- **Edges**: a run made only of the voice's words is echo whatever words it
  holds ("I think it should work"). An unsure word is let go after
  `UNSURE_EXPIRES_MS` with no voice, and the voice comes back up. A
  backchannel said in the gap before the next sentence (nothing audible)
  is kept: it starts the turn once the voice is over. A turn whose voice
  began more than 300 ms after the voice stopped is never judged as echo
  ("Run the tests." repeating the reply is the user's).
- **What the agent is told**: the turn carries how far the reply was heard
  (`heardUpTo`, the Instructions' `{{heardUpTo}}`: "the end", "nothing of
  it", or its last words). The transcript marks the point with a "heard to
  here" chip (`assistant-text`'s cut mark), the rest faint.
- **When it reaches the agent** (`core/spoken-intent.ts`, decided by the
  takeover): while the agent writes, the turn interrupts it
  (`postTurnWhileWritingDelivery`: only if the computer still holds that
  same message being written when the turn lands — a race with a tool
  starting interrupts nothing); while a tool runs, it waits for it like a typed
  turn — a side remark never kills a build. "Stop" alone stops the agent's
  turn (`stopConversation`); with no turn running it only silences the voice.
## Where it lives in the view

- Entry: a `PromptEditorSlots.FloatingAction` (the wave, beside the mic).
  The press turns voice mode on and opens the voice and the microphone in
  the same gesture (`registerVoiceBegin` → the takeover's `begin`).
- Surface: a `Conversation.PromptTakeover` — always mounted under the
  prompt (it holds the sessions), drawn only while it holds the prompt's
  place. The keyboard gives the prompt back (voice mode stays on, the wave
  lit); the wave brings the surface back. The prompt stays mounted, hidden,
  so a `<go>` pick or a template still sends.
- State is page state (`voice-mode-store.ts`): a reload or leaving the
  conversation turns it off.
- A runtime that does not stream (`runtimeStreamsReplies`), or no computer
  behind the page, says "Not read aloud" instead of staying quiet.

## Checking

- `./equin test plugins/conversations/plugins/conversation-view/plugins/voice-mode`
  — the reader, the end of a turn, the token, the question's speech.
- `e2e/scripted-reply.ts` — the `voice-mode/scripted` exhibit with the
  speech host stubbed (the harness's scripted microphone, voiced while the
  script's words are said; nothing is played): a held "and so" not sent, the
  turn sent once with its token, the reply's sentences reaching `say` once
  each, in order, a question said; then over a playing voice its own echo
  and an "mm-hmm" not stopping it, words that do (and the turn they make,
  sent now, with how far the reply was heard), and "stop" stopping the turn.
- `e2e/real-turn.ts` (manual) — a real Sonnet conversation spoken to from
  a WAV (`--wav`, made with `say` + `afconvert`), printing each turn sent
  and its reply measured (words, sentences, lists, code), beside an optional
  typed `--control`.
- Timings: `~/.equin/worktrees/<wt>/logs/voice-mode.jsonl` — end of speech
  → turn sent, turn sent → first token of the reply, each sentence handed →
  heard, and each thinking-level outcome.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Voice mode on a conversation: talk with the agent and hear it. A wave button beside the dictation mic turns it on (per conversation, page state only — first use downloads dictation and the voice), and the prompt box becomes the voice surface (the keyboard gives the prompt back while voice mode keeps going). The microphone stays open: what the user says shows live and is sent as their turn once they pause — the engine's draft settled first so the ending is intact, an ending on a filler ('uh', 'and so', 'euh') held as unfinished — carrying a <voice-mode> token (the Voice mode instructions from Settings → Config, filled with the voice's language and gender), drawn as a Spoken chip and dropped when Stop hands the turn back to the draft. The microphone stays open while the voice speaks: words said over it stop the voice at once and become the user's turn (sent at once while the agent writes, after its running tool otherwise), carrying how far the reply was heard, marked 'heard to here' in the transcript; 'stop' alone stops the agent's turn; the voice's own echo, a cough or an 'mm-hmm' never cut it (judged by the words, not the level). A turn held on a filler goes after a 3 s pause. The agent thinks at low effort while voice mode is on (set live), back to its launch level after. Each reply the main agent writes from then on is said sentence by sentence as it streams, never the reply already on screen and never twice, and an open question is said with its options; the reply in the transcript is bright up to the word being said; a reply that cannot be said says so. Microphone mute, the voice picker and End on the surface. Voice mode, server half: registers the Voice mode config — the instructions every spoken turn carries to the agent (an editable prompt with its declared variables: the reply's language and the voice's gender).
- Web:
  - Contributes:
    - `PromptEditorSlots.FloatingAction` → `VoiceModeEntry`
    - `Conversation.PromptTakeover` → `VoiceModeTakeover`
    - `InlineChip.Tag` "voice-mode-spoken" → `SpokenChip`
    - `ConfigV2.WebRegister` "config"
  - Uses: 50 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `media/speech` ×9
    - `primitives/css/ui-kit` ×8
    - `conversations/conversation-view` ×4
    - `primitives/text-editor` ×4
    - `primitives/text-editor/inline-chip` ×3
    - `config_v2` ×2
    - `conversations/conversation-view/jsonl-viewer/assistant-text` ×2
    - `conversations/conversation-view/pending-turn` ×2
    - `primitives/latest-ref` ×2
    - `conversations/conversation-view/prompt-input.useSetConversationPromptDraft`
    - `conversations.useLiveConversation`
    - `infra/endpoints.useEndpointMutation`
    - `network/live/live-state.foldResource`
    - `network/live.useLive`
    - `primitives/css/badge.Badge`
    - `primitives/css/fill.Fill`
    - `primitives/css/rigid.rigidClass`
    - `primitives/css/text.Text`
    - `primitives/icon-button.IconButton`
    - `primitives/log-channels.clientLog`
    - `primitives/prompt-editor.PromptEditorSlots`
    - `shell/notifications.useToast`
    - `ui/icons.Icon`
- Server:
  - Contributes: `ConfigV2.Register` "config"
  - Uses: `config_v2.ConfigV2`
- Core:
  - Uses:
    - `config_v2.defineConfig`
    - `config_v2/prompts.promptField`
    - `media/speech.speakableSentences`
  - Exports (types):
    - `AgentActivity`
    - `BargeAction`
    - `BargeClass`
    - `BargeEvent`
    - `BargeState`
    - `ListenAction`
    - `ListenEvent`
    - `ListenPhase`
    - `ListenState`
    - `LostTail`
    - `ReadBlock`
    - `ReaderState`
    - `ReaderStep`
    - `ReadingMessage`
    - `SpokenIntent`
    - `SpokenQuestion`
    - `Utterance`
  - Exports (values):
    - `BACKCHANNELS`
    - `bargeIn`
    - `bargeText`
    - `classifyOverlap`
    - `ECHO_SHARE`
    - `END_OF_TURN_PAUSE_MS`
    - `endsUnfinished`
    - `formatSpokenTurn`
    - `HEARD_QUOTE_WORDS`
    - `heardText`
    - `heardUpTo`
    - `HELD_PAUSE_MS`
    - `IMAGINED`
    - `isStopCommand`
    - `judgeOverlap`
    - `listen`
    - `NO_BARGE`
    - `passReading`
    - `questionSentences`
    - `QUIET`
    - `readStep`
    - `spokenIntent`
    - `spokenPart`
    - `spokenTurnLanguage`
    - `startReading`
    - `STOP_PHRASES`
    - `stripSpokenTurn`
    - `UNFINISHED_ENDINGS`
    - `UNSURE_EXPIRES_MS`
    - `VOICE_MODE_RE`
    - `VOICE_MODE_TAG`
    - `VOICE_NOTE_TEMPLATE`
    - `VOICE_NOTE_VARIABLES`
    - `voiceModeConfig`
    - `withoutEchoPrefix`
    - `wordsOf`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/color-palette --faint-foreground`
    - `ui/tokens/color-palette --foreground`
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/color-palette --primary`
    - `ui/tokens/color-palette --primary-text`
    - `ui/tokens/color-palette --toolbar-foreground`
    - `ui/tokens/color-palette --warning`
- Exemptions:
  - Exempts itself from: `e2e-harness/no-request-interception` — `e2e/scripted-reply.ts`, `e2e/voice-pick.ts` (sanctioned)

<!-- AUTOGENERATED:END -->

# voice-mode

Voice mode on a conversation — stages 3 (replies are heard) and 4 (the user
talks) of `research/2026-12-17-conversations-voice-mode.md`. The speech host,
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
  `onVoice`: a captured frame over `VOICE_RMS`) asks the engine to `settle`
  (its draft decoded to the end), and the settled text is sent —
  unless it ends on a filler or a word that leaves the sentence open
  (`UNFINISHED_ENDINGS`, per language, all checked: the engine names no
  language), which is held, drawn with dots, until the user goes on. A held
  turn has no timeout. The pause is never read off the text: the engine's
  draft trails the voice by a second or two, and timing it on the text sent
  "What is it?" one second into "What makes a good unit test, and so…".
- **Never the agent's own voice**: while the voice plays, and
  `ECHO_TAIL_MS` after, the microphone reaches the engine as silence
  (`useSpeechSession({ muted })`). Talking over the agent is the next stage.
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
  script's words are said): a held "and so" not sent, the
  turn sent once with its token, the reply's sentences reaching `say` once
  each, in order, a question said.
- `e2e/real-turn.ts` (manual) — a real Sonnet conversation spoken to from
  a WAV (`--wav`, made with `say` + `afconvert`), printing each turn sent
  and its reply measured (words, sentences, lists, code), beside an optional
  typed `--control`.
- Timings: `~/.equin/worktrees/<wt>/logs/voice-mode.jsonl` — end of speech
  → turn sent, turn sent → first token of the reply, each sentence handed →
  heard, and each thinking-level outcome.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Voice mode on a conversation: talk with the agent and hear it. A wave button beside the dictation mic turns it on (per conversation, page state only — first use downloads dictation and the voice), and the prompt box becomes the voice surface (the keyboard gives the prompt back while voice mode keeps going). The microphone stays open: what the user says shows live and is sent as their turn once they pause — the engine's draft settled first so the ending is intact, an ending on a filler ('uh', 'and so', 'euh') held as unfinished — carrying a <voice-mode> token (the Voice mode instructions from Settings → Config, filled with the voice's language and gender), drawn as a Spoken chip and dropped when Stop hands the turn back to the draft. The agent's voice never reaches the microphone as a turn (deaf while it plays). The agent thinks at low effort while voice mode is on (set live), back to its launch level after. Each reply the main agent writes from then on is said sentence by sentence as it streams, never the reply already on screen and never twice, and an open question is said with its options; the reply in the transcript is bright up to the word being said; a reply that cannot be said says so. Microphone mute, the voice picker and End on the surface. Voice mode, server half: registers the Voice mode config — the instructions every spoken turn carries to the agent (an editable prompt with its declared variables: the reply's language and the voice's gender).
- Web:
  - Contributes:
    - `PromptEditorSlots.FloatingAction` → `VoiceModeEntry`
    - `Conversation.PromptTakeover` → `VoiceModeTakeover`
    - `InlineChip.Tag` "voice-mode-spoken" → `SpokenChip`
    - `ConfigV2.WebRegister` "config"
  - Uses: 45 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `media/speech` ×9
    - `primitives/css/ui-kit` ×8
    - `conversations/conversation-view` ×4
    - `primitives/text-editor` ×3
    - `config_v2` ×2
    - `conversations/conversation-view/jsonl-viewer/assistant-text` ×2
    - `primitives/latest-ref` ×2
    - `primitives/text-editor/inline-chip` ×2
    - `conversations/conversation-view/pending-turn.useSendConversationTurn`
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
    - `ListenAction`
    - `ListenEvent`
    - `ListenPhase`
    - `ListenState`
    - `LostTail`
    - `ReadBlock`
    - `ReaderState`
    - `ReaderStep`
    - `ReadingMessage`
    - `SpokenQuestion`
    - `Utterance`
  - Exports (values):
    - `END_OF_TURN_PAUSE_MS`
    - `endsUnfinished`
    - `formatSpokenTurn`
    - `heardText`
    - `listen`
    - `questionSentences`
    - `QUIET`
    - `readStep`
    - `spokenTurnLanguage`
    - `startReading`
    - `stripSpokenTurn`
    - `UNFINISHED_ENDINGS`
    - `VOICE_MODE_RE`
    - `VOICE_MODE_TAG`
    - `VOICE_NOTE_TEMPLATE`
    - `VOICE_NOTE_VARIABLES`
    - `voiceModeConfig`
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
  - Exempts itself from: `e2e-harness/no-request-interception` — `e2e/scripted-reply.ts` (sanctioned)

<!-- AUTOGENERATED:END -->

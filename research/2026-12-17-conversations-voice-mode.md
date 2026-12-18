# Voice mode on any conversation

Task: task-1797528355-s80dk2. Builds on step 1,
[`2026-12-10-primitives-local-voice-input-v2.md`](./2026-12-10-primitives-local-voice-input-v2.md)
(the local speech host), which reserved the `speak` and `turn` capabilities.

## Context

The user wants to talk to an agent the way the Claude app's voice mode works:
speak, hear the reply, interrupt. That mode is a cascade (speech-to-text → a
text model → text-to-speech), not a speech model, so the same shape fits a
conversation here: Parakeet in (exists), the agent's turn, a local voice out.

This is part A of a larger idea. Part B, a global "concierge" agent that
summarises conversations and dispatches answers, is out of scope and would sit
on top of this.

Decided with the user:

- **Voice: Phonon 31M English** (`gradium/phonon-31m-en`, Apache 2.0, 103 MB of weights — measured in stage 0),
  through `mlx-audio`'s `pocket_tts`. Measured on this machine (M5 Pro):
  0.03–0.04 s to first audio, about 0.4 s for 5.5 s of speech, 0.4 GB peak.
  Under load (load average 15) the same sentence took 2.6–6.3 s.
- **English only for now.** Phonon's French models are gated and
  non-commercial. The agent is told to answer in English.
- **The agent is told it is in voice mode**, per spoken turn.
- **Interruptions are supported**: stopping the voice, and steering the turn.

## What already exists (reuse, don't rebuild)

| Need | Existing piece |
|---|---|
| Send a turn | `useSendConversationTurn` (`conversation-view/pending-turn`), text via `writtenPrompt` |
| Streamed reply | `conversationPartialMessage` (`conversations/core/partial-message.ts`), 50 ms throttle, read with `useLive`; reader precedent `jsonl-viewer/web/use-streaming-stand-ins.ts` |
| Run queued messages now | `interruptConversationTurn` (takes nothing back) |
| Stop a turn | `stopConversation` (returns `rewindText`) |
| Per-turn note drawn as a chip | the `<page-context>` token of `hints/ask` (`core/internal/page-context.ts`, `InlineChip.Tag` in `web/index.ts`) |
| Open questions | `pendingQuestions` (`question-relay`) |
| Mic capture, setup UI | `useSpeechSession`, `useSpeechSetup` (`media/speech`) |
| The only AudioContext constructor | `openAudioContext` (`primitives/dom/audio-context`) |
| UI mount points | `Conversation.ActionBar`, `Conversation.AbovePromptInput` |

## Findings that shape the design

1. **Parakeet holds the last ~2 s as a `partial`** (`RIGHT_CONTEXT = 25` frames
   in `engines/parakeet.py`); words settle only after 2 s more audio or on
   `finish`, which ends the session. A pause timer would send turns without
   their last words. → a `settle` message that flushes and keeps the stream.
2. **The speech socket reconnects when it should fail.** The relay closes with
   1000 and `useReconnectingWebSocket` reconnects on anything but 4000, so a
   dead host silently becomes a new session and sent messages are lost. This is
   a latent dictation bug today. → a one-shot mode where a close before `done`
   is an error.
3. **The host serves a fixed engine set** (`host ??= startHost(...)`, parakeet
   hard-coded in `host.ts`). An engine installed while a session keeps the host
   alive would be refused. → the relay passes the engine's model folder on
   `open`; the host loads engines lazily; `--engine` goes away.
4. **One worker thread per engine.** A whole `generate` in one call cannot be
   abandoned. → pull one chunk per call, check a cancel flag between chunks,
   and stop in-band (`stop` → `stopped`), not by closing the socket.
5. **Only the SDK runtime streams partial messages.** Where the value is
   unavailable, voice output says so; it never stays silently quiet.
6. **A finished reply stays in the partial value.** Voice mode records the
   `messageId` held when it is turned on and never speaks it.
7. **`<equin-context>` is the system-prompt section format** and is parsed back
   for the Instructions card. The per-turn note uses its own `<voice-mode>`
   token, like `<page-context>`.

## Design

### Speech host (`plugins/media/plugins/speech`)

- **Protocol 2** (`core/protocol.ts`, mirrored in `server.py`). `open` is a
  union on `capability`:
  - `transcribe` (unchanged) gains client `settle` → host flushes with silence
    padding, sends the finals and `settled`, keeps the stream open.
  - `speak`: client `say { id, text }` (one sentence), `stop`, `finish`. Host
    `ready { sampleRate }`, `started { id }`, binary s16le PCM, `spoken { id }`,
    `stopped`, `done`. Binary frames belong to the utterance between its
    `started` and `spoken`.
- **Engines** (`core/engines.ts`): a `capability` field; `PHONON_ENGINE` joins
  the closed list. Python registry keyed by capability; `server.py` gets one
  `_process` per capability. A speak engine exposes `load(dir)` and
  `speak(text) -> iterator of float32 chunks`.
- **Engine folder on open** (`machine/internal/relay.ts`, `host.ts`): the relay
  resolves the engine's deps and model folder (`readyNow`, `downloadedFile`)
  and sends it to the host with `open`. No per-engine code in `host.ts`.
- **Deps** (`deps/`): a sha-pinned `speech-phonon-31m-en` model dep (same
  `download` shape as Parakeet), and `mlx-audio` in the Python env, subject to
  stage 0.
- **Web**: `useSpeakSession({ engine })` → `{ state, say, stop }`, and a PCM
  player (an AudioWorklet ring buffer on `openAudioContext`) that reports which
  utterance is playing and how far. `useSpeechSession` gains `settle()`.
- **Chunker** (`core/speakable.ts`, pure): streamed markdown → sentences. Short
  first clause; skips code fences, tables, `<go>` and other markup.

### One-shot sockets (`plugins/primitives/plugins/networking`)

`useReconnectingWebSocket` gains a one-shot mode: any close the caller did not
ask for surfaces as an error. Both speech hooks use it.

### Voice mode (`plugins/conversations/plugins/conversation-view/plugins/voice-mode`)

- **Toggle** in `Conversation.ActionBar`; per conversation, page state only.
  Not ready → the Set up flow of `useSpeechSetup` for both engines.
- **Status bar** in `Conversation.AbovePromptInput`: listening (live partial),
  sending, working, speaking; mute and stop.
- **Out**: a pure reducer over `useLive(conversationPartialMessage)` keeps a
  spoken offset per `(messageId, block index)` and feeds closed sentences of
  `text` blocks to `say`. A block's `closed: true` flushes its tail. A new
  `messageId` or a null value while a block was open means the tail was lost:
  it stops and says so in the bar. Tool calls and thinking are silent in v1.
- **In**: finals accumulate; after a pause (config, default ~700 ms with no
  new partial) it calls `settle()`, then sends the settled text with
  `useSendConversationTurn`.
- **Agent note**: a `<voice-mode>` token appended to each spoken turn, drawn as
  a "Spoken" chip (`InlineChip.Tag`). Its wording is a config prompt field:
  the user is listening, lead with two spoken sentences, keep details on
  screen, answer in English. Stripped from `rewindText` when a stop returns the
  turn to the draft. Typed turns carry no note.
- **Questions**: an open question is spoken (question, then option labels). A
  spoken reply is a normal message, which already goes in the question's place.

### Voices (extensible from the start)

Phonon English is the only voice shipped, but nothing is shaped around one
voice or one language:

- **A voice catalogue as plain data** (`core/voices.ts`, a closed list like
  `SPEECH_ENGINES`): `{ id, label, engine, language, gender, engineVoice }`.
  Adding a voice of an existing engine is one entry (plus its file in the
  model dep); adding a language or a model is an engine entry, its dep and its
  Python module.
- **The speak session names a voice**, not an engine: `open { capability:
  "speak", voice }`. The relay resolves the voice's engine and model folder.
  Switching voice is a new speak session; the page keeps one per engine in use.
- **Voice mode's settings** (`voiceModeConfig`, Settings → Config): the
  preferred voice per language. The reply's language picks the voice; a
  language with no voice falls back to the configured default language, and
  the note tells the agent which language to answer in.
- **The agent changing the voice** (a tool call, as the user believes the
  Claude app does): not built now. It needs the chosen voice to be server
  state the page reads live (a per-conversation live value) and one MCP tool
  that writes it. The catalogue and `open { voice }` above are what that tool
  would use, so adding it later changes no wire.

### Speaking style (the agent note's default wording)

**The note is a prompt the user can read and overwrite**: a `config_v2/prompts`
prompt field (Settings → Config → Voice mode → Instructions), the same
mechanism as Ask equin's instructions (`askConfig.instructions`). The whole
note is the template; its default is the wording below; its declared variables
(`{{language}}`, `{{voiceGender}}`, `{{heardUpTo}}`) are filled per turn with
`renderPrompt`, and a save naming an unknown variable is refused. No wording
lives in code.

Added after the user's review (2026-12-17). The note is a config prompt field;
its default tells the agent to talk as on the phone:

- Short sentences. No lists, no markdown, no code read aloud.
- One idea per reply, then give the floor back. Written detail goes on screen
  only when it is needed there (a diff, a table) or asked for.
- Never repeat something word for word.
- Punctuation sets the rhythm: a full stop is a pause, three dots a
  hesitation. The chunker keeps punctuation intact. To verify in stage 2:
  Phonon honours both.
- Before a tool call that may take a while, say a short line ("I'm looking at
  that") so the user never hears silence. Text before a tool call already
  streams, so it is spoken at once. This replaces "tool calls are silent".
- After an interruption, continue from what was heard (the turn says where).
- Template variables filled per turn: the output language, and the voice's
  grammatical gender (from the voice preset), for languages that mark it.

Two rules are the client's, not the agent's, because an agent turn costs
seconds:

- **The user has not finished.** An utterance ending on a filler ("uh", "and
  so", "euh", "et du coup": a per-language list) is not sent; the client keeps
  listening and may play a short backchannel sound. Stage 6's end-of-turn
  model generalises this (done: the turn's audio is judged first).
- **Language.** Parakeet v3 detects the language itself (to verify in stage 1;
  the engine takes no language today). The detected language of the user's
  turn fills the note's output-language variable, once a voice exists for it.

**Thinking.** Effort is a launch flag today (`effort-provider`: `--effort`),
fixed for the life of the process. Voice mode wants little or no thinking for
latency. Stage 0 checks whether the SDK runtime can change it on a live
conversation; if not, the note asks for a direct answer and the Set up flow
recommends a low-effort conversation. Thinking blocks are never spoken.

### Interruptions

- The mic stays open while the agent speaks. The first partial ducks playback.
- A partial of two or more words that is not an echo of what is being spoken
  (word overlap against the last spoken sentences) confirms it: `stop`, drop
  the queue, mark the rest of that message as unheard.
- Finals heard while speaking with no confirmed interruption are dropped.
  `No flaw:` acoustic echo is outside our control; the browser's echo
  cancellation is the first line, this is the bound around it.
- The interrupting turn is sent with "interrupted after hearing: …", then
  `interruptConversationTurn`, so it reaches the agent now.
- The exact utterance "stop" calls `stopConversation`.

## Stages

Each stage is shippable and verified alone.

0. **Spike, no product code.** `uv lock` with `mlx-audio` on Python ≥ 3.15;
   load Phonon from a local folder with `HF_HUB_OFFLINE=1` (`pocket_tts/utils.py`
   calls `hf_hub_download`); measure what the env grows by; measure Phonon's
   first audio while Parakeet runs every 300 ms. If it does not resolve or is
   too heavy for dictation-only users: vendor the Apache-2.0 Phonon model code
   into `equin_speech/engines/phonon.py`, or give speak its own env. Bring the
   result to the user before stage 2.
1. **Plumbing** (improves dictation too): one-shot socket mode; engine folder
   on `open` and lazy engines; protocol 2 with `settle`.
2. **Speak capability**: engine `capability`, the speak wire with in-band
   `stop`, the Phonon dep and engine, `useSpeakSession`, the PCM player.
3. **Voice mode, output only**: chunker, reducer, toggle, status bar. You type
   or dictate; replies are spoken.
4. **Voice mode, input**: settle-based end of turn, the `<voice-mode>` token
   and chip, spoken questions.
5. **Interruptions**.
6. **End of turn** (done 2026-12-18): a `turn` engine, Smart Turn v3.2 on
   MLX (32 MB), judges each pause from the audio; an unfinished turn keeps
   the floor, bounded at 3 s
   (`research/2026-12-18-conversations-voice-mode-turn-end.md`). Later:
   spoken cues for long tool runs; French.

## Risks

- **Load.** Voice will stutter when builds and agents saturate the machine.
  Measured, not yet addressed; stage 0 quantifies it, and host priority is the
  likely fix.
- **Echo on laptop speakers** may defeat barge-in; headphones avoid it.
- **`mlx-audio` on Python 3.15** and its footprint (transformers, scipy,
  sentencepiece) for users who only dictate: decided in stage 0.
- **Agent latency** dominates (seconds to first token). Voice mode shows
  "working"; it does not hide it.
- **A Parakeet stream open for minutes**: behaviour over time is unchecked.

## Verification

- **Pure tests** beside their source: `speakable` (code fences, tables, `<go>`,
  short first clause, closed tail); the spoken-offset reducer (skips the held
  message, detects a lost tail); the echo-overlap check; token format and
  strip.
- **jsdom** (`web/__tests__/`): a one-shot close is an error, never a
  reconnect; the speak session over a fake socket.
- **Python** (`selftest.py` pattern): a speak run checking chunk timing and
  that `stop` interrupts mid-generation; a transcribe run sending `settle`
  mid-file; both at once for contention.
- **e2e** (`voice-mode/e2e/`): host stubbed, toggle on, a scripted partial
  message; assert the sentences that reach `say` and that the sent turn carries
  the token.
- **By hand** on the worktree build: speak a question, hear the reply, talk
  over it. Log three timings with `clientLog`: end of speech → sent, sent →
  first token, first sentence → first audio.
- `./equin test <paths>`, `./equin check`, `./equin build`.

## Stage 0 results (2026-12-17)

Measured on the M5 Pro (64 GB) in scratch envs built exactly as `pythonEnv`
builds `speech-python` (uv 0.13.15, uv-managed CPython 3.15.3, `uv sync
--frozen --no-install-project --no-dev`). The machine was busy throughout: load
average 17–61 (the background agents and builds), stated per measurement. No
product code changed.

**Verdict: mlx-audio fits in the speech host's env. Keep one env; do not
vendor and do not split.** The details below change stages 1 to 4 in places
(see *What changes in the plan*).

### 1. Lock and install on Python ≥ 3.15: yes, no wheel missing

- `uv lock` with `mlx-audio` added resolves 54 packages (19 new). Every
  new package has a `cp315` or `abi3` / pure wheel for macOS arm64 (cffi,
  charset-normalizer, markupsafe, miniaudio, regex, scipy 1.18.1,
  sentencepiece 0.2.3 are `cp315`; tokenizers, safetensors, kernels are
  `abi3`), so nothing builds from source.
- The lock's cooldown cutoff (`exclude-newer = 2026-12-11`) resolves
  **mlx-audio 0.6.10**; 0.6.12 (published 2026-12-15) needs the cutoff to pass.
  0.6.10 loads and runs Phonon 31M too (checked), so stage 2 can add the
  dependency at once, with no per-package cutoff override.
- New packages: mlx-audio, transformers, scipy, tokenizers, sentencepiece,
  safetensors, kernels, miniaudio, sounddevice, requests (+ urllib3, certifi,
  charset-normalizer, idna), jinja2, markupsafe, regex, cffi, pycparser,
  tomlkit.

### 2. Offline load from a local folder: yes

Loaded and generated with `HF_HUB_OFFLINE=1` **and** a socket guard that
raises on any inet `connect`: it never fired. mlx-audio's `load(path)` returns
a local path untouched (`get_model_path`); `hf_hub_download` in
`pocket_tts/utils.py` is only reached for `hf://` / `https://` voices and the
legacy predefined voice names, so the engine must always pass a voice file
path.

The pinned model dep needs **four files** (a folder with only these loads and
speaks), from `gradium/phonon-31m-en` at revision
`0a1604157a6c659480e779361a61f809451d0d49`:

| File | Size | sha256 |
|---|---|---|
| `config.json` | 4.6 KB | `b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85` |
| `model.safetensors` | 102.8 MB | `8a04cf833cfe69b67c2ec968b2d31244655b9accc84ade9c0ebcc176f2074607` |
| `tokenizer.model` | 65 KB | `82e4572006d64d483317074c22c368e87779640b6f3a9dcd07b7caae32b030ce` |
| `default-voice.safetensors` | 256 KB | `dc537478eaadc1a5257fcda2e3501ab81e14c111a5d95a5838f350db2afd0f1a` |

More voices are 256 KB embeddings in `gradium/phonon-voices` (`voices/<id>.safetensors`),
one dep file each: the voice catalogue's `engineVoice` is that file name.

### 3. What a dictation-only user pays

| | Env on disk | Cold install (empty uv cache) |
|---|---|---|
| Today (`speech-python`) | 301 MB | 2.0 s |
| With mlx-audio | 473 MB (+172 MB) | 2.0 s |

On this link the download is not the cost; on a slow link it is ~170 MB more
(the Parakeet weights are 2.5 GB, so the setup grows by about 6%). The growth
is scipy 71 MB, transformers 59 MB, mlx-audio 14 MB, tokenizers 10 MB,
kernels 7 MB, sentencepiece 4 MB. The host's memory does not grow for
dictation: the engine imports nothing until it is loaded. Loading Phonon
imports scipy, sentencepiece, tokenizers, huggingface_hub and requests, but
**not transformers** (it is installed, never imported on this path).

Why not the fallbacks: vendoring the Apache-2.0 model code means ~2,350 lines
of `pocket_tts` plus mlx-audio's Mimi codec modules and audio utils, kept in
step by hand, to save 172 MB; a separate env doubles MLX (245 MB) and the
setup flow for no gain; Gradium's own runtime (`xn-ptts`) is unmeasured.
Revisit only if mlx-audio stops resolving on a future Python.

### 4. Speed, alone and beside Parakeet

Each engine on its own single thread, as the host runs them (MLX state is per
thread: a model loaded on one thread fails on another with "There is no
Stream(cpu, 1) in current thread"). Three sentences (1.4 s, 3.5 s and 7 s of
speech) × 5 runs per setting. First audio counts building the voice state.

| Setting | Load avg | First audio | RTF (gen time / audio) |
|---|---|---|---|
| Phonon alone | 20–22 | 12–20 ms | 0.09–0.23 (median 0.11) |
| Phonon + Parakeet every 300 ms | 17–18 | 9–21 ms | 0.08–0.12 |
| Phonon + Parakeet every 300 ms | 29–31 | 11–37 ms | 0.08–0.15 |
| Phonon + Parakeet every 300 ms | 22 → 61 (spike) | 22 ms – **6.0 s** | 0.2 – **23** (one 6.9 s sentence took 160 s) |

Parakeet's 300 ms step in the same runs: p50 63–66 ms / p95 77–151 ms with
Phonon beside it at load 17–31; alone, p50 64 ms / p95 105 ms at load 29, but
p50 213 ms / p95 601 ms at load 45; during the spike, with Phonon,
p50 604 ms / p95 15.8 s.

Reading: **the two engines do not hurt each other** (same numbers alone and
together at the same load); **machine load does**, badly and in bursts. At
load 45+ dictation itself falls behind real time, and speech output stalls
for seconds mid-sentence. Peak MLX memory: Phonon 0.29 GB; both together
2.5–2.7 GB (Parakeet's share). Phonon load: 1.2–2.3 s quiet, 13–16 s at load 40+
(first import of the env from a cold disk cache included).

So the Risks section's "host priority is the likely fix" is now the first
thing stage 2 must try. The stalls are CPU scheduling, not GPU: the GPU work
per step is milliseconds. An engine thread that cannot run for seconds needs a
higher priority for the host process (or its engine threads). The player also
needs a buffer that absorbs a stall, and a stalled voice must show as such in
the bar.

### 5. Punctuation and rhythm

Silences of ≥ 150 ms inside each clip (first and last silence excluded):

| Clip | Text | Length | Inner pauses |
|---|---|---|---|
| `p1-full-stops.wav` | I checked the build. It passed. Then I pushed it. | 3.76 s | 340 ms (one of two full stops) |
| `p1-commas.wav` | I checked the build, it passed, then I pushed it. | 3.44 s | 160 ms |
| `p1-no-punct.wav` | I checked the build it passed then I pushed it | 2.72 s | none |
| `p2-ellipsis.wav` | Well... I think it works. But... I'm not sure. | 4.56 s | 360 ms, 440 ms |
| `p2-no-ellipsis.wav` | Well I think it works. But I'm not sure. | 2.88 s | none |
| `p3-question.wav` | Do you want me to push it now? | 2.16 s | none |
| `p4-dash.wav` | There is one problem - the socket reconnects when it should fail. | 4.32 s | 440 ms |

Three dots reliably make a hesitation; a dash makes a pause; commas a short
one. A full stop inside a sentence group is honoured only sometimes. The
chunker already sends one sentence per `say`, so the gap between two `say`s
is where a full stop's pause comes from: the player should insert a short
silence (≈ 250 ms, tunable) between utterances instead of relying on the
model. The clips are in the stage 0 scratch dir (not durable); to regenerate
them, or any number here, run the spike scripts kept in
[`2026-12-17-conversations-voice-mode-stage0/`](./2026-12-17-conversations-voice-mode-stage0/):
`bench.py <phonon dir> <parakeet dir> <out dir> alone|contended|asr_only|punct [runs] [speech python src] [16 kHz wav]`
and `lang.py <speech python src> <parakeet dir> <wav>`, with the env's python
run as `python -I`.

### 6. Changing the thinking level on a live conversation: yes, through the SDK

The Agent SDK in use (0.3.345) has `Query.applyFlagSettings({ effortLevel })`:
"the inline `settings` option of `query()`, applied mid-session … Only
available in streaming input mode" (`sdk.d.ts`), and `bin/agent.ts` runs
`query()` in streaming-input mode. Also `setMaxThinkingTokens(n | null)`.
`bin/agent.ts` wires only `setModel` today (`case "setModel"`), so the change
is one agent command (`setEffort` → `applyFlagSettings({ effortLevel })`, an
addition advertised in `hello` like the others) plus its endpoint. Not
exercised against a live agent in this spike: the evidence is the SDK's typed
API and its documentation. Two caveats from the same doc: a level change sent
without an `ultracode` key turns ultracode off, and `null` returns to the
model's default. So voice mode can lower effort when it is turned on and
restore it when it is turned off, instead of recommending a low-effort
conversation.

### 7. Parakeet v3 and a language switch in one stream: follows it, but names no language

One stream, 300 ms steps, no language setting, over English → French →
English (macOS `say` voices Samantha / Thomas, 16 kHz):

> I would like to check the build status of the voice mode branch, and then
> open the latest report about the speech host. Ensuite, peux-tu me dire
> pourquoi le serveur de dictée redémarre toutes les 10 minutes, et qui a
> modifié la configuration hier soir? Okay, thanks. Now please summarize the
> open questions for me.

Word-for-word right, accents included (synthetic voices: clean audio, not a
real mic). But Parakeet returns **text only, no language id**
(`parakeet-mlx`'s results carry no language field). So "the detected language
of the user's turn fills the note's language variable" needs a text-language
detector on the final text; nothing to get from the engine.

### What changes in the plan

- **Stage 2, Phonon engine**: build the voice state **fresh for every
  utterance** (`get_state_for_audio_prompt`, as mlx-audio's `generate()`
  does). Reusing one state across `generate_audio_stream` calls is a trap: it
  reads the prompt length from the state's current offset, so each utterance
  conditions on the previous one, and lengths drift (a 6-word line ran 1.3 s
  to 8 s). Building it costs nothing measurable (first audio stays 10–20 ms).
- **Stage 2**: `generate_audio_stream` yields one 80 ms frame per step, which
  is the "pull one chunk, check cancel" shape the design wants; no change.
- **Stage 2**: the model dep is four files, 103 MB (not 64 MB); always pass a
  voice file path, never a name, so nothing reaches `hf_hub_download`.
- **Stage 2 (moved up from Risks)**: host scheduling priority, a stall-tolerant
  player buffer, and a visible "voice stalled" state. Load is the one real
  risk measured.
- **Stage 3**: the player adds the pause between sentences; the model does not
  pause reliably at a full stop.
- **Thinking**: voice mode can set effort live (new agent command), not only
  recommend a low-effort conversation.
- **Language**: needs a text-language detector; Parakeet gives no language.

## Stage 4 — as built (2026-12-18)

The user talks: turns are hands-free, a note on every spoken turn tells the agent how to talk, thinking drops to `low` while voice mode is on, and questions are spoken.

**Hands-free turns.**
- The microphone opens with the voice, in the same press.
- The end of a turn is the pure reducer `listen` (voice-mode `core/turn-end.ts`). The input is a pause of 800 ms with no *voice*: a captured frame whose RMS is over `VOICE_RMS` = 0.01 (`useSpeechSession`'s new `onVoice`).
- On that pause the engine is asked to `settle`, so the ending is kept.
- A turn ending on a filler or an open word (`UNFINISHED_ENDINGS`, en + fr, every list checked because Parakeet names no language) is held and drawn with dots. A held turn has no timeout.
- Timing the pause on the text did not work: the draft trails the voice by 1–2 s, so turns were cut in the middle of a sentence ("What is it?").

**Never the agent's voice.** While the voice plays, and 300 ms after it, the microphone reaches the engine as silence (`muted`). The surface's mute is the microphone's mute, the same silence. Words heard with no voice under them are dropped and logged: in near-silence Parakeet makes up "Thank you.", "Mm-hmm." and ".".

**The note.**
- A `<voice-mode language="…">` token is appended to the turn. Its body is the Settings → Config → Voice mode → Instructions prompt field, with variables `{{language}}` and `{{voiceGender}}`.
- In the transcript it is drawn as a "Spoken" chip.
- The chip is `sentOnly`: `draftFromSentTurn` drops it wherever a sent turn goes back to a draft (Stop, Rewind / Fork, Push & Exit), so it never rides on a typed turn.
- Inline chips gain `spansLines`: the token's body holds blank lines, and chips were matched line by line. Ask equin's `<page-context>` had the same problem.

**Thinking.**
- Live effort works. The runtime-sdk agent gains a `setEffort` command (the SDK's `applyFlagSettings`), announced in its hello by `effortLive`. The endpoint is `POST /api/conversations/:id/effort`.
- Voice mode sets `low` on, and on off sets `as-launched` (ultracode kept).
- An agent started before this change answers `unsupported` and keeps its level.

**Questions.** A held AskUserQuestion is said once per tool call: the question, then its option labels. The spoken answer is an ordinary turn; the question is withdrawn as for any typed reply.

**Speech host fix.** Parakeet heard nothing after a pause of 12 s or more (8 s was fine), which a voice session hits all the time. Between utterances the stream now keeps only 4 s of left context and resets its decoder state (`QUIET_CONTEXT`). Both halves are needed.

**Measured on the build** (Sonnet, a fake microphone playing `say` WAVs, conv-1797547574-lzjky8):
- "What makes a good unit test, and so … How do I keep one fast?" was held through "and so" and sent once, whole.
- Reply length:
  - spoken reply: 80 words, 9 sentences, no list or code;
  - typed control: 413 words, with lists and markdown;
  - in an earlier spoken run: 72 words, 6 sentences.
- AskUserQuestion: "Should I use tabs or spaces for indentation?" then "Spaces or Tabs?" were said. The spoken answer "Spaces." was heard as "Caesars" (one word, right after the voice stopped).
- A rule added in Settings ("Start every reply with the exact word Roger") was followed on the next spoken turn: "Roger. Why do programmers prefer dark mode…".
- Timings (`logs/voice-mode.jsonl`):
  - end of speech → turn sent: 908–1298 ms (800 ms pause plus the settle);
  - turn sent → first token: 632–1097 ms;
  - first sentence handed → heard: 40–78 ms.

**For the interruption stage.**
- The microphone is deaf while the voice plays and for 300 ms after. Talking over the agent needs echo cancellation or a reference-signal gate, not the mute.
- An answer said right as the voice ends is clipped, which is likely how "Spaces" became "Caesars".
- `VOICE_RMS` is one fixed threshold: a loud room holds the pause open. It is not adaptive.
- A held turn waits forever.
- Language is guessed from no signal.
- A settle in the middle of a sentence can change a nearby word (older than stage 4). Voice mode only settles after a pause.

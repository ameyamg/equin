# Voice mode stage 5: talking over the agent

Task: task-1797549649-epc62i. Stage 5 of
[`2026-12-17-conversations-voice-mode.md`](./2026-12-17-conversations-voice-mode.md)
(read its "Interruptions" and "Stage 4 — as built").

## Context

Stage 4 makes the microphone deaf while the agent's voice plays and for
300 ms after (`useSpeechSession({ muted })`), so its own voice is never sent
as the user's turn. The cost: nothing said over the agent is heard, and an
answer said as the voice stops is clipped ("Spaces" heard as "Caesars").
The user wants to cut in: the voice stops at once, what they said is their
turn, the agent is told how far it was heard and gets the turn now; "stop"
stops the turn; a cough, an "mm-hm" or the agent's own voice never cuts it.

## What echo does on this machine (measured 2026-12-18, then stopped)

Measured before the user asked that no test play sound (see the report):
headless Chrome for Testing, the MacBook Pro's built-in speakers and
microphone, `getUserMedia({ echoCancellation, noiseSuppression })` as
`useSpeechSession` asks, the "agent" (`say` Samantha, 24 kHz) played by the
page through its own AudioContext as the PCM player does, the "user"
(`say` Daniel) played by `afplay`, outside Chrome. Two runs with the
canceller, one without; Parakeet v3 run offline over each capture.

| | Agent's voice at the mic | Parakeet heard |
|---|---|---|
| canceller off | −27 to −31 dBFS (floor −63) | the agent's whole reply, word for word |
| canceller on, first ~5 s of a capture | −30 to −45 dBFS residue | none of the agent's words |
| canceller on, after | −60 to −70 dBFS (the floor) | none of the agent's words |
| user over the agent, canceller on | user at −18 to −27 dBFS | "Wait, actually. Let's look at the report first." (both runs) |

Reading:

- **Chrome's canceller is Chrome-wide** (its reference is what Chrome plays,
  any context of the page): it removed the page's playback and kept a voice
  played outside Chrome. So the user's own voice survives it.
- **Its residue makes no words**: even unconverged, the level crossed
  `VOICE_RMS` (−40 dBFS) but Parakeet transcribed nothing of it.
- So the canceller is the first line, and the level is not a discriminator
  (residue and voice overlap in the first seconds). The discriminator is
  **the words**. Two runs on one machine: indicative only. Headphones,
  another browser, Bluetooth speakers (longer, variable delay) are untested.

## Design

### 1. The microphone stays open (`voice-mode`, `media/speech`)

`deaf` and `ECHO_TAIL_MS` muting go. The engine always hears the
microphone (the user's mute still zeroes it). What it hears while the voice
plays goes through the barge-in decision instead of the turn reducer.

### 2. The barge-in decision — pure (`voice-mode/core/barge-in.ts`)

`bargeIn(state, event, ctx)` over the words heard since the voice began
(finals + the draft), with `ctx.spoken` = the sentences being said and the
last ones said. Classifies the candidate text:

- **echo** — most of its word PAIRS, in order (≥ 60 %), are pairs of what
  is being said, counted across its sentences (an echo runs from one into
  the next, a word misheard: "one line. Should I put"); one word alone: a
  word of it. The canceller's bound, `No flaw:` acoustic echo is outside our
  control. A stretch that starts with an echo run and goes on with the
  user's own words has the run left out, the rest judged alone and sent
  (`judgeOverlap`: "Sure, I looked at the build. Stop." is a stop).
- **noise** — no voice under it (the session's `onVoice` since it began), or
  a phrase Parakeet makes up in near-silence (`IMAGINED`: "thank you", "mm
  hmm", ".").
- **backchannel** — every word is one (`BACKCHANNELS`: "mm-hmm", "uh-huh",
  "yeah", "right", "okay", "oui", "d'accord", …, per language, all checked;
  a hum by its shape, however the engine spells it — measured "MMH", "M M
  huh", "MM Hum"). The backchannels set aside, the rest is judged: a hum
  inside the echo is not a cut-in, "okay, stop" is a stop.
- **stop** — exactly a stop phrase (`STOP_PHRASES`: "stop", "stop it",
  "please stop", "arrête", …).
- **speech** — two or more words, none of the above.
- **unsure** — one word that is none of the above: wait for the next.

`stop` and `speech` **cut in**. A final that is echo, noise or backchannel
is dropped (logged), not carried. A first non-echo word **ducks** the voice
(its gain lowered, `PcmPlayer.duck`), undone when the words are dropped:
the user hears at once that they are heard. When the voice ends on its own
with words still pending (unsure, backchannel), they become the start of the
user's turn: the answer said as the voice stops is no longer clipped.

### 3. Cutting in (`use-voice-mode`)

- `speak.stop()` → `{ cut, dropped }`: the reply is **heard up to** the
  sentences played plus the share of the cut one (`spokenPart`).
- The reader passes the message (`passReading`): its rest is never said.
- The transcript mark: a new `ReadAloudMark` state `cut` (`assistant-text`):
  the heard words bright, the rest faint, and a **"heard to here"** pill at
  the cut, as the mock's `#voice-interrupted`. The pill is an inline token
  `assistant-text` inserts into the markdown it draws at the heard point
  (a word-aligned offset into the source, never inside code), drawn by an
  `InlineChip.Tag`; a Highlight cannot add an element, and React's DOM
  cannot be edited.
- The candidate words seed the turn reducer (`listen`, phase `hearing`); the
  turn ends at the next pause as any turn.

### 4. The turn

- **The note** gains `{{heardUpTo}}` (declared variable): the last words
  heard of the reply that was cut (`"…they never reached my change"`), or
  `the end`. The default template gains one line: continue from there, never
  start over.
- **Now, not at the next tool boundary**: a new `TurnDelivery`,
  `postTurnNowDelivery` (`pending-turn`), posts the turn then
  `interruptConversationTurn`. Used only when the agent is **writing**
  (the streaming message's last open block is text or thinking). While a
  tool runs (a build), the turn is queued as today: a side remark never
  kills a build.
- **"stop"**: a turn that is exactly a stop phrase is not sent. If the agent
  is busy, `stopConversation` (its `rewindText`, if any, back into the
  prompt draft as Stop does); the voice is silenced either way.

### 5. Carried over from stage 4

- **A held turn ends**: holding, `HELD_PAUSE_MS` (3 s) with no voice sends
  it (`listen` gains `held-pause`).
- **The voice threshold follows the room** (`media/speech/core/voice-gate.ts`,
  pure): a frame carries voice when its RMS is over both `VOICE_RMS_MIN`
  and 4× (12 dB) the room's floor, the floor a slow minimum follower of the
  frames' RMS (rises over seconds, falls at once). A loud room no longer
  holds the pause open; the measurement above shows the floor moving from
  −40 to −65 dBFS within a capture as the processing settles.

### 6. Surface (mock `proto-1789643584-ldt6?voice-look=takeover#voice-interrupted`)

- Cut in: "You", the user's words with the dots (the mock's caption).
- Spoken chip inline after the words (the token follows the words with a
  space, not a blank line).
- End filled (`secondary`), not outlined.
- Border: the mock's tones — accent while listening/speaking/working, the
  text colour while the user talks or is held, warning on warn.

## Verification (no sound: the user asked that no test play audio)

- Pure tests: `barge-in.test.ts` (echo vs speech vs noise vs backchannel vs
  stop, a mixed echo-then-speech draft, a dropped final, the hand-over when
  the voice ends), `turn-end.test.ts` (held pause), `voice-gate.test.ts`,
  `heard-up-to` (what the agent is told), the cut offset in the markdown.
- `e2e/scripted-reply.ts` extended (speech host stubbed, playback stubbed —
  no sound): words over the voice stop it, the sent turn carries the heard
  point and goes with an interrupt; "stop" calls Stop; echo of the spoken
  sentence and "mm-hmm" do not stop it.
- A fake-microphone run on the real engines with playback muted: a WAV of the
  agent's voice with a user's voice mixed over it, asserting the transcript
  and the decision per case, N tries each, and first word → stop time.
- The real-speaker echo case is **not** verified after the stop order: left
  for the user to try by hand.

### Results (2026-12-18, nothing played: fake microphone, `--disable-audio-output`)

- Pure tests pass (voice-mode, assistant-text, media/speech, pending-turn).
  `e2e/scripted-reply.ts`: 29/29. `e2e/voice-pick.ts`: 7/7 (a voice picked
  opens the next session in it, the next reply is said in it, the pick holds
  over a reload).
- `e2e/barge-in-wav.ts`, real Parakeet + Phonon, the agent's reply mixed in
  at −30 dB RMS (the echo with NO canceller: the worst case) and a user's
  recorded voice over it at 8.2 s, 3 tries per case, final batch:

  | case | expected | result | first voiced frame → silence |
  |---|---|---|---|
  | echo only | no stop, no turn | 3/3 | — |
  | "Wait, actually, look at the report first." over echo | cut | 3/3 | 258–266 ms |
  | "mm-hmm" over echo | no stop | 3/3 | — |
  | "yeah" over echo | no stop | 3/3 | — |
  | cough over echo | no stop | 3/3 | — |
  | "Stop." over echo | stop | 3/3 | 460–561 ms |
  | "Wait…" with no echo | cut | 3/3 | 450–1149 ms |

- What the batches found and fixed on the way: echo pairs counted only
  within a sentence; echo-then-user judged as one stretch; hum spellings
  ("MMH", "M M huh"); an all-echo run read as speech once its "I"/"it" were
  set aside as backchannels ("Should I push it?" sent as a turn).
- Still failing / limits:
  - With no canceller at all, the engine sometimes makes words up from the
    echo that are not the echo's ("same thing."), and two of them cut in
    (seen in earlier batches, 1 of 3 tries). Words cannot catch it; the
    browser's echo cancellation is what removes the echo in real use.
  - The echo's last word can lead the user's turn ("build. Wait, …", 2/3):
    a single echo word is not stripped (a run of two is).
  - A static WAV's echo does not follow what the page plays: the mixes are
    cut at 8.6 s for the cut cases, and the reply WAV must be regenerated
    when the voice's pacing changes (it was, after the pace change).
- The real-speaker echo case (Chrome's canceller on this machine's speakers
  and mic) was NOT measured after the stop order; left for the user to try
  by hand.

# Voice mode pace

## Context

The user, after listening to voice mode: "The voice is a bit too slow. Can it be
speed up?" (task-1797551953-i24z7w). There is no speed setting. Measured
before choosing where to change pace (Phonon 31M through mlx-audio 0.6.10
`pocket_tts`, 5 sentences / 44 words of a typical reply, all 12 voices,
scripts in the task's scratch dir):

| Part of what is heard (Reuben) | Seconds | Share |
|---|---|---|
| Speech (first to last voiced frame) | 10.08 | 65 % |
| Silence the model generates **after** each sentence | 3.42 (0.68 / sentence) | 22 % |
| The player's gap between sentences | 1.25 (0.25 / sentence) | 8 % |
| Lead-in before each sentence | 0.74 | 5 % |

- The voices speak at 232–278 wpm while speaking (Hadley slowest, Edwin
  fastest); as heard, 159–174 wpm. **About 1.05 s of dead air between every
  two sentences** — the first clause ("I looked at the build log,") included.
  That, not the voice, is what drags.
- The tail is digital silence (−70 to −80 dBFS RMS): `pocket_tts` raises its
  end-of-speech flag ~0.4 s late, then generates `frames_after_eos` (3, or 5
  for ≤ 4 words) more 80 ms frames.
- The model has no pace control: `generate()` takes none; resampling the
  voice prompt's 125 latent frames (to sound like a faster speaker) changed
  the rate by −1…+5 % (noise) at ×1.15–×1.5.
- Resampling playback raises the pitch: ruled out.

## Design

Three layers, each at its cause.

### 1. The host drops the model's trailing silence (always)

`engines/phonon.py` `speak()`: a frame whose RMS is under −55 dBFS is held
back; the next voiced frame flushes the held ones (a pause inside a sentence
is kept whole); the end of the utterance drops them. Voiced frames are never
delayed, so first audio and stop are unchanged; generation keeps running to
the model's own end (no threshold change on its EOS). No wire change.

### 2. The pause between sentences is the player's, from the text

`PcmPlayer.expect(id, pauseMs)`: the silence after the utterance. The hook
derives it from the sentence's text (`core/speakable.ts`,
`pauseAfter(text)`): a clause (ends `,` `;` `:` `—`, the opening clause
`speakableSentences` cuts) 120 ms, a sentence 400 ms. Measured result at
pace 1: ~0.25 s / ~0.53 s of silence instead of ~1.05 s (with the model's
own lead-in), Reuben 174 → ~215 wpm as heard.

### 3. A pace setting: pitch-preserving time stretch in the page player

- A `pace` field in `speechVoiceConfig` (a plugin has one config document,
  so beside the per-language voices; Settings → Config): a closed list `0.8 ·
  0.9 · 1 · 1.1 · 1.2 · 1.35 · 1.5`, default `1`. `usePreferredPace()` reads
  it (`loading` until known) with `pick`. Same for every voice (their own
  rates differ ±9 %).
- `useSpeakSession({ voice, pace })`: the player plays speech at `pace`
  through WSOLA (`web/internal/time-stretch.ts`, streaming: 21 ms Hann
  windows, 50 % overlap, ±5 ms similarity search; identity at 1) and divides
  the pauses by it. Pitch is kept; artifacts grow past ~1.5, hence the cap.
- **Takes effect on the next sentence**: a sentence keeps the pace it
  started at; `player.setPace(p)` silences what is scheduled of every
  sentence not heard yet and schedules it again from its raw frames at the
  new pace (the host generates far ahead of playback, so the next sentence
  is usually already scheduled).
- `playedMs` / `durationMs` stay **heard** time, at the pace the sentence
  played: their ratio maps to the text at any pace (documented; tested).
- Cost: page CPU of ~3 M multiply-adds per second of audio (a few ms per
  80 ms frame) only when pace ≠ 1; ~30 ms of input lookahead within a
  sentence (no extra first-audio delay — the 160 ms prebuffer is larger).
- Control: a Pace section in the voice pill's menu (voice-surface.tsx),
  beside the voices; and Settings.

Rejected: host-side stretch (cannot re-pace sentences already generated, so
a change would wait for the queue); lowering `eos_threshold` (may clip last
words; trimming is exact); per-voice target wpm (rates vary with the text,
not just the voice).

## Files

- `plugins/media/plugins/speech/python/equin_speech/engines/phonon.py` — trim.
- `plugins/media/plugins/speech/core/speakable.ts` (+test) — `pauseAfter`.
- `plugins/media/plugins/speech/core/pace-config.ts`, `core/index.ts`, web/server barrels — the setting.
- `plugins/media/plugins/speech/web/internal/time-stretch.ts` (+test), `pcm-player.ts` (+test), `use-speak-session.ts`, `use-preferred-pace.ts`.
- `plugins/conversations/plugins/conversation-view/plugins/voice-mode/web/internal/use-voice-mode.ts`, `components/voice-surface.tsx` — pace in, Pace menu.
- `plugins/media/plugins/speech/CLAUDE.md` — playback section.

## Verification

- Tests: WSOLA length ≈ input / pace and identity at 1, pitch kept (zero-crossing
  rate of a tone unchanged); player: pause from text, paced durations,
  `playedMs` at pace, re-pace of unstarted sentences, stop at pace.
- wav files of the same sentences at 0.8 / 1 / 1.2 / 1.5 rendered through
  the shipped TS stretcher, words per minute measured on each; before (old
  tail + 250 ms gap) included. No audio played on the machine.
- Build; before/after of the voice pill menu registered.

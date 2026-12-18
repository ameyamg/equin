# Voice mode: where a spoken turn ends

Stage 6 of `research/2026-12-17-conversations-voice-mode.md`. The user's
report: "Agent starts too early. I don't have time to finish my sentence if I
hesitate." Before this change a turn was sent after a fixed pause in the
voice (`END_OF_TURN_PAUSE_MS`, 0.8 s), so any hesitation longer than that cut
the sentence in two.

## What other voice agents do

None of them just raise the pause. They decide from what was said (text or
audio), and fall back to a longer timeout when the model says the turn is
unfinished. Primary sources, read 2026-12-18:

| System | How it ends a turn | Bounds |
|---|---|---|
| Pipecat + Smart Turn v3 (github.com/pipecat-ai/smart-turn, docs.pipecat.ai) | VAD `stop_secs` 0.2 s, then an audio model on the whole turn (≤ 8 s, 500 ms pre-speech); incomplete → wait | fallback `stop_secs` 3.0 s |
| LiveKit Agents turn detector (docs.livekit.io/agents/build/turns) | audio model (v1 / v1-mini; earlier a text model) on the turn | `min_endpointing_delay` 0.3 s (text model: 0.5), `max_endpointing_delay` 2.5 s (text: 3.0) |
| OpenAI Realtime `semantic_vad` (platform.openai.com/docs/guides/realtime-vad) | model on the words; `eagerness` low / medium / high | max timeout 8 / 4 / 2 s; `server_vad` silence 500 ms |
| Deepgram Flux (developers.deepgram.com/docs/flux) | the ASR model scores end of turn | `eot_threshold` 0.7, `eot_timeout_ms` 5000 |
| AssemblyAI Universal-Streaming (assemblyai.com/docs) | punctuation-aware end of turn | `min_end_of_turn_silence` 128–512 ms, `max_turn_silence` 640–1280 ms |

Models considered:

- **Smart Turn v3.2** (Pipecat): BSD-2-Clause code and weights, training
  data CC-BY-4.0, not gated, 23 languages including French. A Whisper-Tiny
  encoder, attention pooling and a small classifier; 16 kHz audio, at most
  the last 8 s. fp32 ONNX 32 MB, int8 8.7 MB. **Chosen.**
- LiveKit's turn detector: the LiveKit model licence, not an open one.
- Namo (text, Apache-2.0, ~295 MB), TEN turn detection (licence restricts
  use), Vogent (gated, English only): not taken.

## The design

`core/turn-end.ts` (`listen`), per turn:

1. **hearing** — the user talks. A pause in the VOICE of
   `TURN_CHECK_PAUSE_MS` (300 ms, the voice gate's frames — not the text,
   which trails the voice by 1–2 s) asks the turn model (**judging**).
2. The model's verdict on the turn's audio (from its first voiced frame
   minus 500 ms, at most 8 s) comes back in ~5–15 ms.
   - ≥ `FINISHED_THRESHOLD` (0.5): **settling** — the engine's draft is
     settled so the last words are intact, then sent. Unless the words end
     on a filler, an open word ("the", "to", "de") or a comma: then
     **unfinished** after all.
   - below: **unfinished**. The surface says "Go on" with dots, still
     listening. The user's voice brings it back to hearing; the next pause
     judges the whole turn again.
3. **The bound**: an unfinished turn is sent as it is after
   `UNFINISHED_PAUSE_MS` (3 s) with no voice, plus the settle (~50–100 ms).
   No wait is longer. 3 s is Pipecat's fallback, and between LiveKit's 2.5 s
   and OpenAI's 4 s (medium).

The second line of defence is the agent: the default Voice mode
instructions now say a turn that stops mid-sentence means the user was cut
off while thinking — say a few words that show what was heard ("The scroll
bug… go on.") and give the floor back, never guess the rest.

### Smart Turn on MLX

onnxruntime has no wheel for the speech host's Python (3.15), so
`engines/smart_turn.py` rebuilds the network on MLX and reads its weights
from the pinned fp32 ONNX file (hf `pipecat-ai/smart-turn-v3` at
`f766f81d3cfdf7737ac64aad813d91bbfd56bf93`, `smart-turn-v3.2-gpu.onnx`,
32,411,198 bytes, sha256 `ab8dc64b…dc539be`) with a small protobuf reader —
no new package. The int8 file was not used: it differs from fp32 by up to
0.74 on the same windows.

Checked against onnxruntime (a Python 3.14 scratch env) on 78 windows of
the corpus below (`ref.py`, `port.py`): largest difference 0.0138, the same
verdict on all 78. About 8–12 ms per judgement on the M5 Pro, loaded in
1.0 s, beside Parakeet in the same host.

Offline, the model alone at 0.5 (`windows.py`): finished turns 20/26 judged
finished (French 4/8), mid-hesitation windows 18/26 judged unfinished. The
words check and the 3 s bound cover part of the rest.

## Measured

Corpus (`make_corpus.py`): 52 clips made with macOS `say -o` (never played)
in 13 voices, 26 hesitant (18 English, 8 French: pauses of 1–3 s in mid
sentence, with and without "uh" / "um" / "euh") and 26 finished, in four
WAVs with 6 s between clips and −62 dBFS noise. Each WAV is fed as the
microphone to the `voice-mode/ear` exhibit (`e2e/turn-end-wav.ts`) on the
real engines; nothing is played.

"Cut": a hesitant clip sent as two turns or more. "end→sent": from the end
of the clip's speech to the turn sent.

Before: build-1797589724-k3n97h (main's turn end, the fixed harness).
After: build-1797594236-jsp6v1. Same corpus, same harness, 2026-12-18.

| | Before (0.8 s pause) | After (Smart Turn + 3 s bound) |
|---|---|---|
| Hesitations cut | **18 / 26** (EN 11/18, FR 7/8) | **7 / 26** (EN 6/18, FR 1/8) |
| Finished turns cut | 0 / 25 | 0 / 25 |
| Finished: end of speech → sent, median | 1267 ms | **771 ms** |
| Finished: p90 / max | 1450 / 1652 ms | 3371 / 3414 ms |
| Finished turns waited out (> 2.5 s) | 0 / 25 | 3 / 25 ("Okay.", two French) |
| Pause in the voice → sent, median | 958 ms | 466 ms |
| Hesitant turns sent whole: median wait | 1315 ms | 759 ms (5 of 19 waited out the 3 s) |

"Oui." was lost in both (too short for the voice gate and the engine).

The waited-out turns are the price of the bound: when the model calls a
finished turn unfinished, it goes after 3 s plus the settle (max seen 3.5 s
from the end of speech). The median finished turn is half a second faster
than before: 300 ms of pause instead of 800, and a judgement of ~10 ms.

## What still fails

- **7 hesitations still cut**: the model judged the
  half-sentence finished and its words did not end open. "Could you
  summarize | what changed", "So the thing I'm worried about is | …", "It
  would be great if you could | …", "Je voudrais que tu regardes | …" end
  where a sentence could end; "The problem is that when I pause | …" and
  "Before you push | …" ended on a comma the engine did not write; "Remind
  me to | …" was heard as "Remind me too". The agent's instructions are the
  second line: it is told such a turn means the user was cut off.
- **Finished turns that wait 3 s**: "Okay.", "Ouvre le dernier rapport.",
  "D'accord, on fait comme ça." — short turns and French, where the model
  is weakest (offline, 4/8 French finished turns judged finished).
- **The corpus is synthetic.** `say` voices hesitate with clean silence and
  no breath or drawl; Smart Turn is trained on real speech, whose prosody
  (a falling pitch, a drawn-out "uh") is what it reads. Real speech should
  do better on both counts; it was not measured (no sound may be played
  here, and no real recordings were available).
- **The engine's mishearings** reach the words check: "Remind me too",
  "Show me the div", "Cush it" — the turn end does not fix the
  transcription.
- `e2e/scripted-reply.ts` failed once in four runs on its first case (the
  scripted microphone's tone not heard as voice for that turn, so its
  first word was dropped as words with no voice); not reproduced in the
  three runs after.

## Two faults found on the way

**A settle storm.** After every settle the engine drafts a "." over the
silence. The first build took that as words: a turn, judged at once,
settled — which drafted the next ".": a settle every ~50–300 ms for as long
as the room was quiet, and the next turn's first words were lost in it
("Can you check why the dictation server…" sent as "Dictation server…").
Two causes: punctuation alone counted as words, and the page delivered the
draft a render late, after the `settled` behind it, so a stale "." read as
the user going on. Now a turn needs a letter or a digit (`hasWords`), and
drafts reach the reducer through `useSpeechSession({ onPartial })`, in order
with finals and `settled`.

**The test harness.**

The first runs lost a quarter of the clips, before and after: headless Chromium with `--disable-audio-output` moves a
context whose output is all zeros (the capture worklet, pulled by its
destination) to a slower clock after ~30 s of silence — a 100 ms frame
every ~310 ms. So the WAV's words reached the engine late and torn. The
harness's fake microphone now keeps every context that connects to its
destination humming at −120 dBFS (`e2e-harness/e2e/fake-microphone.ts`);
after that, frames arrived in real time (one every 5.0 s per 50, for the
whole file). Whether a real Chrome with a real output device does the same
after 30 s of voice mode was not checked: it would need sound.

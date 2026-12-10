# Local voice input (step 1), v2: a Python speech host with Parakeet as its first engine

Task: task-1796915710-705p6j. Supersedes `2026-12-10-primitives-local-voice-input.md`.

The change from v1: the user chose the long-term shape. That is one local
**speech host** process (Python/MLX) with a stable protocol, Parakeet
(`parakeet-mlx`) as its first engine, and built to grow into step 2's
conversation mode (end-of-turn detection, voice output, possibly a full-duplex
model). The host therefore no longer belongs to the prompt editor. It is a media
capability that voice-input is the first consumer of.

## Context

The prompt editor's mic (`plugins/primitives/plugins/prompt-editor/plugins/voice-input`)
uses Web Speech. In Chrome that sends the audio to Google's servers; its
punctuation is weak and it stops after silences. Goals:

- On-device dictation on Apple Silicon.
- **Strictly opt-in:** an install that does not enable it pays nothing (no
  download, install, boot, memory, CPU or eager bundle).
- An architecture that step 2 extends rather than replaces.

## Design

### 1. Placement

- **New `plugins/media/plugins/speech/`**: an umbrella beside `player`,
  `ffmpeg` and `image-gen`. Its children:
  - **`host`**: the speech host process, its deps, its protocol and the web
    client hook. It is not Parakeet-specific.
  - **`parakeet`**: the first engine. It contributes its model dep and its
    Python module.
  - Step 2 adds `turn-detect`, `tts`, etc. as sibling engines.
- `primitives/prompt-editor/voice-input` stays where it is and becomes a
  **consumer**. It only chooses between Web Speech and the speech host.

### 2. The protocol: the long-lived contract

The protocol is versioned and declared once in `speech/host/core` as zod
schemas:

- Every frame carries a `session` id. Binary frames are audio; text frames are
  JSON control and event messages.
- Client → host:
  - `open { session, capability: "transcribe", engine, sampleRate: 16000, lang? }`
  - binary audio frames: Int16 mono, ~100 ms each
  - `close { session }`, which flushes the session
- Host → client:
  - `ready { session }` / `warming { session }`
  - `partial { session, text }` / `final { session, text }`
  - `error { session, kind, message }`
- Step 2 adds capabilities (`turn`, `speak`) and message kinds (`endOfTurn`,
  outgoing audio frames). Nothing in step 1's messages changes.
- Engines are **data on the host side**:
  - The Python host loads an engine module by name from a registry that each
    engine plugin contributes.
  - The TS side has the list of engines as plain data in `core/` (a closed
    list), with each engine's dep ids.
  - Consumers name a capability, plus an engine only where the user picked one.

### 3. Opt-in: everything is a dep, installed only on Set up

- **`speech-python`** (`speech/host/deps`): `pythonEnv({ project: ".../host/python" })`
  - The project holds the host server plus each engine's Python package as a
    uv workspace member. The engine packages are tiny; their weights are
    separate deps.
  - Dependencies: `mlx`, `parakeet-mlx`, `numpy`, `websockets`/asyncio.
  - sizeHint is measured during the build (estimated ≈200 MB).
- **`speech-parakeet-v3`** (`speech/parakeet/deps`):
  `download({ files: [...] })` of the `mlx-community/parakeet-tdt-0.6b-v3`
  files, sha256-pinned.
  - Size measured during the build (estimated ≈1.2 GB).
  - It carries `updates: { none: "pinned model; bump the pin by hand" }`.
  - Python never fetches weights itself; the host is handed paths from
    `downloadedFile(ready, …)`.
- Nothing is installed at install, postinstall, build or boot.
  - Pressing **Set up** calls `installDepEndpoint` for the engine's deps
    (python env + model).
  - Progress comes from the `deps.states` live value.
  - `requestDep` + `onDepInstallSettled` resume the request path
    (`sonata/transcription/server/internal/dep-ready.ts` `awaitDepReady` is
    the precedent).
- The 14-day `sweepUnusedDeps` removes both when unused, and Debug →
  Dependencies lists them.

### 4. The process: on demand, one per machine, exits when idle

The template is the browser engine host
(`apps/browser/plugins/engine/bin/host.ts`, `machine/internal/host-client.ts`,
`relay.ts`).

- `defineDaemon({ name: "speech.host", startedBy: "on-demand", where: "host-singleton", restart: { kind: "never" } })`.
- `speech/host/bin/host.ts` is a tiny detached launcher. It uses a `flockTry`
  singleton and an atomic `status.json`, and it spawns
  `python -m equin_speech.server` from the `speech-python` env on a Unix
  socket.
- `machine/` `ensureSpeechHost()`:
  - Gates on `readyNow` of the python dep and the requested engine's deps.
    Not ready → `needs-setup`, never a fallback.
  - Launches the host, and replaces it when the code id differs.
- Engines load lazily inside the host on their first `open`, so step 2's
  engines cost nothing until used.
- **Idle exit:** 10 minutes after the last session closes, the host exits,
  returning its ≈1.5–2 GB. A "keep warm" lease (like the browser's
  `resident.ts`) is a follow-up.
- Platform: available on macOS / Apple Silicon. Elsewhere the server reports
  `unsupported` and the engine option is hidden.
  - Another backend can implement the same protocol later.

### 5. Audio path and the web client

- `speech/host/web`:
  - `useSpeechSession({ capability, engine })` returns a state:
    `needs-setup | installing | warming | listening{partial} | error | idle`,
    plus `start()`, `stop()`, and an `onFinal` callback.
  - Internally it uses `getUserMedia`, an AudioWorklet that downsamples to
    16 kHz Int16, and `useReconnectingWs({ binaryType: "arraybuffer" })`
    (`primitives/networking`).
  - The worklet and session code are lazy-loaded on the first `start()`.
- `speech/host/machine`: a socket route relays bytes to the host's Unix socket
  (`engine/machine/internal/relay.ts` pattern).
- Python host:
  - Uses parakeet-mlx's streaming transcriber with a pause-based split.
  - Emits `partial` while you speak and a `final` on each pause and on
    `close`.

### 6. Consumer: voice-input

- A `voice-input` config (`defineConfig`) with an `engine` select: `browser`
  (Web Speech, **default**) or `local`.
  - It is read with `useConfigResult`, so not-loaded renders as loading.
  - `local` is hidden when the server reports `unsupported`.
- `useDictation(insertText)` dispatches between the kept
  `useSpeechRecognition` and `useSpeechSession({ capability: "transcribe", engine: "parakeet" })`.
- `VoiceInputButton` draws the shared states:
  - The pulse while listening.
  - The partial text as a faint hint beside the mic, never in the editor.
  - A small popover for Set up / installing (logTail + size) / error.
  - Each `final` is inserted with `insertText`.

### Cost when not opted in

| Cost | Without opt-in | After opt-in |
|---|---|---|
| Disk / download | 0 | ≈1.4 GB once per machine (measured during the build); swept after 14 days unused |
| Install / build / boot | 0 | One off-event-loop install job |
| Memory / CPU | 0 | Only while dictating, plus up to 10 min idle |
| Eager web bundle | The config read + the engine switch | Lazy chunk on first start |

Known trade-off: MLX runs on the GPU, so it uses more power while dictating than
a Neural-Engine engine. A Core ML engine (FluidAudio) can be added later behind
the same protocol.

## Files

- `plugins/media/plugins/speech/` (umbrella `CLAUDE.md`)
  - `host/`:
    - `core/` (protocol schemas, engine list)
    - `deps/` (`speech-python`)
    - `python/` (`pyproject.toml`, `uv.lock`, `equin_speech/server.py`,
      `engines.py`)
    - `bin/host.ts`
    - `machine/` (ensureSpeechHost, relay)
    - `server/` (daemon registration, availability)
    - `web/` (`useSpeechSession`, worklet)
  - `parakeet/`:
    - `deps/` (`speech-parakeet-v3`)
    - `python/` (`equin_speech_parakeet/`, a workspace member)
    - `core/` (its engine entry)
- `plugins/primitives/plugins/prompt-editor/plugins/voice-input/`
  - `core/config.ts`
  - `web/components/use-dictation.ts`
  - `voice-input-button.tsx`
  - The description is updated.
- Reused:
  - `infra/deps` (+ `python`, `download` kinds)
  - `infra/spawn/daemon` (+ `bundle`)
  - `packages/flock`
  - `primitives/networking`
  - `config_v2`
  - the browser engine host as the template.

## Verification

- **Default build:**
  - No `speech-*` in `cache/deps`.
  - No `speech.host` in Background activity.
  - Debug → Dependencies shows both deps `absent`.
  - The mic behaves exactly as today (Web Speech).
- **Opt-in:**
  - Set `engine: local`, then Set up: installing → ready.
  - Press the mic: warming → listening, with partial hints and finals inserted.
  - Stop, wait 10 minutes, and check the host is gone.
- **Tests (`./equin test`):**
  - protocol schema round-trip
  - downsampler
  - `useDictation` switch (jsdom)
  - the Python host fed a recorded WAV over the socket, asserting
    `partial`/`final`
- **Manual:** a paragraph with technical words compared against Web Speech.
  The user's accent is checked on their build.

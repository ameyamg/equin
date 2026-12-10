# Local voice input (step 1): opt-in on-device dictation

Task: task-1796915710-705p6j. Scope: dictation only. The conversation mode is parked.

## Context

The prompt editor's mic button (`plugins/primitives/plugins/prompt-editor/plugins/voice-input`)
uses the browser's Web Speech API. In Chrome that sends the audio to Google's
servers. Punctuation is weak, technical words come out wrong, and it stops after
silences. The goal is on-device dictation on Apple Silicon with
**NVIDIA Parakeet TDT 0.6B v3**, run through `parakeet-mlx`.

**Hard constraint:** an equin install that does not opt in pays **nothing**: no
download, no install step, no boot or startup work, no resident memory or CPU,
and no extra web bundle on the eager path.

## Design

### 1. Two engines behind one hook, chosen by a setting

- Add a `voice-input` config with an `engine` select:
  `browser` (Web Speech, the **default**) or `local` (on-device).
  - Register it with `defineConfig` from `config_v2/core`.
  - It is shown only on macOS on Apple Silicon. The server knows the host
    platform, and that is the host the model runs on.
- `useDictation(onText)` replaces `useSpeechRecognition`. It reads the config
  with `useConfigResult`, so "not loaded yet" is a loading state, never the
  default engine. It then delegates to that engine's hook. Both hooks return
  one state type:
  - `idle | needs-setup | installing | warming | listening{partial} | error`
- `browser` keeps today's code path unchanged, so a user who never opts in
  keeps today's behaviour.

### 2. The opt-in: model and runtime as deps

Add a new sub-plugin `voice-input/plugins/local-stt/`, nested under the plugin
it extends. No new top-level primitive.

`deps/index.ts` declares two deps:
- **`stt-python`**: `pythonEnv({ project: ".../local-stt/python" })` with
  `parakeet-mlx`, `mlx` and `numpy`.
  - sizeHint ≈ 200 MB. This must be measured during the build.
- **`stt-parakeet-v3`**: a `download({ files: [...] })` dep pinned by sha256
  to the `mlx-community/parakeet-tdt-0.6b-v3` files on Hugging Face.
  - Its size must be measured; bf16 weights are expected at about 1.2 GB.
  - It carries `updates: { none: "pinned model; bump by hand" }`.
  - The model is **never** downloaded by Python at run time (unlike
    `beat_features.py`), so its bytes are pinned, visible in Debug →
    Dependencies, and removed by the 14-day sweep when unused.

Both deps sit in the host-wide content-addressed cache:
- Nothing is installed at `./equin` install or postinstall time.
- Nothing is installed at build or boot.
- They install only when the user presses **Set up** in the popover, which
  calls the existing `installDepEndpoint`.
- The UI renders the existing `deps.states` live value
  (absent / installing {logTail} / ready / failed).
- `requestDep` / `onDepInstallSettled` resume the request path.
  `awaitDepReady` in `sonata/transcription/server/internal/dep-ready.ts` is the
  precedent.
- Percent progress would be new. v1 shows the logTail plus the size hint.
  Adding byte progress to the `download` kind is a follow-up only if it
  matters.

### 3. The runtime: an on-demand host process with an idle exit

Modelled on the browser engine host
(`apps/browser/plugins/engine/bin/host.ts` + `machine/internal/host-client.ts`):

- `defineDaemon({ name: "local-stt.host", startedBy: "on-demand", where: "host-singleton", restart: { kind: "never" } })`.
- `bin/host.ts` is launched detached, as one per machine, through a `flockTry`
  singleton. It runs the Python worker from the `stt-python` env and passes
  the model path from `downloadedFile(ready, …)`.
- **It is spawned only when the user presses the mic with `engine: local`.**
  There is no boot hook.
- It **exits after 10 minutes without a session**, which returns its memory
  (about 1.5–2 GB while loaded).
  - Cold start, i.e. loading the model, takes a few seconds and shows as
    `warming`.
  - A "keep warm" lease (like the browser's `resident.ts`) is a follow-up, not
    v1.
- `ensureHost` gates on `readyNow` for both deps. The answer is `needs-setup`,
  never a fallback to Web Speech.

### 4. Audio path

- Web side:
  - `getUserMedia({ audio: true })`.
  - An AudioWorklet downsamples to 16 kHz mono Int16 and sends ~100 ms frames
    over `useReconnectingWs({ binaryType: "arraybuffer" })`
    (`primitives/networking`).
- `machine/` socket route: it relays bytes to the host's Unix socket, as
  `engine/machine/internal/relay.ts` does.
- Host side:
  - It feeds parakeet-mlx's streaming transcriber.
  - It sends back JSON `{ partial }` and `{ final }` frames.
  - On stop it flushes and sends the last `final`.
- Text is inserted through the existing `insertText` on each `final`.
  - The `partial` text is drawn as a ghost hint beside the mic, not into the
    editor, so the editor never holds text that later changes.
- The worklet module and the local engine's web code are **lazy-loaded**
  (`primitives/lazy-component` or a dynamic import) on the first press with
  `engine: local`. The eager bundle gains only the config read and the engine
  switch.

### Cost summary for a user who never opts in

| Cost | Without opt-in | After opt-in |
|---|---|---|
| Download / disk | 0 | ≈1.4 GB once per machine (measured during the build); removed by the sweep after 14 days unused |
| Install / build time | 0 | One install job, run off the event loop |
| Startup / boot | 0 (no boot daemon, no dep check) | 0 |
| Memory / CPU | 0 | Only while dictating, plus up to 10 min idle |
| Web bundle | A few hundred bytes (engine switch) | Lazy chunk on first use |

## Files

- `plugins/primitives/plugins/prompt-editor/plugins/voice-input/web/components/`
  - `use-dictation.ts` (new switch)
  - `use-speech-recognition.ts` (kept as the `browser` engine)
  - `voice-input-button.tsx`: renders the states, plus a small popover for
    Set up / install progress / errors
- `.../voice-input/core/` holds the config and the shared `DictationState`
  type.
- `.../voice-input/plugins/local-stt/`:
  - `deps/index.ts`
  - `python/` (`pyproject.toml`, `uv.lock`, `equin_stt/server.py`)
  - `bin/host.ts`
  - `machine/` (ensureHost + relay)
  - `server/` (daemon registration, platform availability)
  - `web/` (worklet, `useLocalDictation`)
- Reuse:
  - `infra/deps` (`defineDep`, `pythonEnv`, `download`, `readyNow`,
    `requestDep`, `installDepEndpoint`, `deps.states`)
  - `infra/spawn/daemon`
  - `daemon/plugins/bundle`
  - `packages/flock`
  - `primitives/networking` `useReconnectingWs`
  - The browser engine host as the template.

## Verification

- **Default install:**
  - Build the worktree and confirm that `cache/deps` has no `stt-*` entry.
  - No `local-stt.host` appears in Background activity.
  - Debug → Dependencies lists both deps as `absent`.
  - The mic still uses Web Speech.
- **Opt in:**
  - Set `engine: local`, then press Set up and watch the state go from
    installing to ready.
  - Press the mic: `warming`, then `listening`, with text appearing on pauses
    and on stop.
  - Stop and wait 10 minutes, then check the host process has exited.
- **Tests:**
  - `use-dictation` engine switch (jsdom, mocked engines).
  - Host protocol (frames in, `partial`/`final` out) with a recorded WAV
    through the Python worker.
  - Downsampler unit test.
  - Run them with `./equin test`.
- **Manual:** dictate a paragraph with technical words (rebase, worktree,
  plugin names) and compare the result with Web Speech.

## Open questions

- **Engine:** parakeet-mlx (Python, reuses `pythonEnv`, recommended) vs
  FluidAudio (Swift/Core ML, runs on the Neural Engine so it is lighter on
  power, but needs a native build dep) vs Apple SpeechAnalyzer (about 0
  download, since the OS manages the model, but it needs a Swift helper and
  its accent quality is unknown). The engine contract keeps this swappable.
  Decide after the user's accent test.
- Do Web Speech users stay on Google's service by default, or does Web Speech
  become an opt-in too? v1 keeps it as the default, so nothing changes for
  them.

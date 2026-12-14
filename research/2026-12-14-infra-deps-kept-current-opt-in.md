# infra/deps: a dependency someone installed by hand is kept current

## Context

On-device dictation (media/speech) asked the user to "Set up" again on
2026-12-14 though they had opted in on 2026-12-10. Cause: the dependency
upgrade `5a80167e54` moved `speech:filelock`, `speech:idna` and mise's `uv`,
so `speech-python`'s identity (a hash of its lock files and toolchain) moved.
The install from Dec 10 now has an old identity, `deps.states` reads the new
identity as `absent`, and `useSpeechSetup` treats any `absent` as "never opted
in". Nothing installs the new identity: the speech host never installs (opting
in is the user's choice), and an upgrade only edits lock files. The opt-in
was never recorded, so it was lost the first time an identity moved. Every
lock bump for speech, and every `uv` bump, would bring the button back. Its
tooltip also always said "≈2.8 GB", even when only the ≈300 MB env was missing.

## Design

**A durable "kept" mark per dependency (infra/deps).**

- `cache/deps/<id>/kept.json` (`{ at }`): this machine wants `<id>`
  installed. It is written by the install endpoint (`POST /api/deps/install`:
  an explicit user install, either the dictation opt-in or Debug →
  Dependencies' Install) and removed by the remove endpoint (Remove = opt
  out). `ensureDep` / `requestDep` from a feature's first use, and
  `./equin deps install` (checks, e2e), do not mark: only a person's
  install does.
- It sits beside the identity dirs, so it outlives any one identity. The
  sweep only walks directories, so it skips the mark. Reclaiming the whole
  cache forgets it along with the payloads, which is right: re-downloading GBs
  after a disk reclaim must not happen on its own.
- Engine API (`deps/` barrel): `markDepKept(dep)`, `unmarkDepKept(dep)`,
  `isDepKept(dep)`.
- `DepRow` gains `kept: boolean` (set in `deps.states`' loader). The
  cache watcher already hears the file, so the row updates live.

**Kept current, pushed by the restart that follows an advance.** The deps
server half gains a `deps.keep-current` warm-up (`defineWarmup`, scope `host`:
on the desktop this runs on main's serving backend only, once per boot, never
in exec). Main restarts after every advance, so it runs on each new main,
with the new lock files. For every declared dependency that is kept and whose
current state is `absent`, it calls `requestDep`, which enqueues the
existing `deps.install` supervised job. `failed` is left alone, so a broken
install is not retried every boot. It stays visible until someone clicks
Retry. The pass reads one small file per dependency, and derives an identity
only for kept ones.

**The dictation button (media/speech, voice-input).**

- `SpeechSetup.absent` gains `update: boolean` (a dependency of the engine is
  kept, meaning the user opted in before) and `sizeHint` becomes what is
  missing: the engine's total when every dependency is absent, otherwise the
  missing dependencies' own hints.
- The button reads "Update on-device dictation (≈300 MB)" instead of
  "Set up" when `update`. Clicking it installs the missing dependencies, as
  before. On main it is normally already `installing` from the warm-up.
- The speech host's `needs-setup` message is unchanged.

## Not done

- No backfill: an opt-in made before this change has no mark. The next click
  (Set up / Update) writes it.
- A worktree build whose identity differs from main's is not auto-installed
  (the warm-up is main-only). Its button says Update, and one click installs.

## Files

- `plugins/infra/plugins/deps/deps/internal/kept.ts` (new) + barrel exports
- `plugins/infra/plugins/deps/deps/internal/store.ts` (path of the mark)
- `plugins/infra/plugins/deps/core/internal/dep-state.ts` (`DepRow.kept`)
- `plugins/infra/plugins/deps/machine/internal/{handlers,live}.ts`
- `plugins/infra/plugins/deps/server/internal/keep-current.ts` (warm-up) + `server/index.ts`
- `plugins/media/plugins/speech/web/internal/use-speech-setup.ts`
- `plugins/primitives/plugins/prompt-editor/plugins/voice-input/web/components/local-voice-button.tsx`
- docs: infra/deps CLAUDE.md, media/speech CLAUDE.md

## Verification

- Unit tests: kept mark round trip in a temp store; the sweep leaves
  `kept.json` in place; `combine` (absent/update/size hint).
- `./equin build`. On the worktree build, Debug → Dependencies shows
  `kept` live after Install / Remove.

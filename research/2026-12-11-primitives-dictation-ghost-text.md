# Dictation: the words not settled yet, drawn inline in the field

## Context

The mic (`prompt-editor/voice-input`) draws the on-device engine's in-progress
words as a muted caption to the LEFT of the mic, outside the text. The user
wants them inline, where they will land — a faint ghost run at the caret that
turns into real text when the engine settles it. The browser engine (Web
Speech) shows nothing in progress at all (`interimResults = false`).

## Design

### text-editor: a provisional-text primitive (`useProvisionalText`)

`text-editor/web` exports `useProvisionalText(): { show(text), settle(text) }`,
callable in any `TextEditor`'s subtree (like `useInsertMarkdown`).

- **`ProvisionalTextNode`** — an inline `DecoratorNode` (`web/internal/provisional-text.tsx`),
  registered by `buildInitialConfig` in every editor. It renders its text faint
  and italic; the caret can never enter it (a decorator), so typing never lands
  in it. `getTextContent()` returns its text, so the placeholder hides while it
  shows.
- **Never part of the value.** `$serializeRootToMarkdown` and `rawNodeLength`
  skip it explicitly, so `onChange`, the kept draft, `useReadMarkdown`,
  `useTakeMarkdownWith` and the caret mapping never see it. Its updates change no
  markdown, so `ValueSyncPlugin` emits nothing.
- **`show(text)`**: updates the live node's text; creates it at the caret
  (`selection.insertNodes`, the caret lands after it) or, with no caret, at the
  end of the last paragraph without creating a selection (no focus steal);
  `show("")` removes it. Tagged `history-merge`: no undo entry.
- **`settle(text)`**: puts the caret where the ghost is, removes it and inserts
  the text through the one insert (`$insertMarkdownSnippet`) — one undoable step,
  focus as `useInsertMarkdown`. No ghost: inserts at the caret, as today.
- **One live ghost per editor.** The live node's key is held per editor
  (WeakMap). A `ProvisionalTextPlugin` (mounted by `TextEditor`) removes any
  provisional node that is not the live one when it appears — what an undo
  restoring an older state, or a paste of copied ghost, would otherwise leave
  behind forever.

### voice-input: the mic dictates through it

- `VoiceInputProps` goes away: `VoiceInputButton` reads `useProvisionalText()`
  itself (both its mounts — the prompt editor's FloatingAction and
  `DictationButton` — are inside the composer). `DictationButton` stays the
  exported name.
- Local engine: the session's `onFinal` → `settle`; the state's partial
  (listening / finishing, else `""`) → `show` in an effect, `show("")` on
  unmount. The caption beside the mic is removed.
- Browser engine: `interimResults = true`; the non-final results' transcript →
  `show`, a final one → `settle`, end / error → `show("")`.

## Files

- `plugins/primitives/plugins/text-editor/web/internal/provisional-text.tsx` (new: node, hook, plugin)
- `.../text-editor/web/internal/markdown.ts`, `lexical-config.ts`, `components/text-editor-impl.tsx`, `web/index.ts`, `CLAUDE.md`
- `plugins/primitives/plugins/prompt-editor/plugins/voice-input/web/components/*` (props removed, local + browser buttons, speech-recognition hook)

## Verification

- jsdom test (`text-editor/web/__tests__`): show → markdown unchanged and no
  onChange; show again replaces; settle → text at the ghost, ghost gone;
  show("") removes; undo after settle leaves no ghost.
- `./equin build`, then in the agent composer dictate with the on-device engine:
  the faint words sit at the caret and become text.

# Element picker: pick inside content frames (prototypes)

## Context

The element picker (`primitives/ui-context/element-picker`) can't see into a
prototype. A prototype is untrusted content on its own origin
(`<id>.content.localhost`, sandboxed `ContentFrame`). While the picker is armed,
`PickerOverlay` sets `pointer-events:none` on every frame (`FRAMES_INERT`), so a
pick over a prototype reports the `<iframe>` element. The user wants to point at
"this button in the prototype", including the variant and the state they are
looking at.

The agreed design (option A): the outer `<ui-context>` stays exactly what it is
today (equin URL, lineage, the iframe's selector, `PrototypeFrame` owner). A
nested `<in-frame>` part names the inner element. Prototypes fill in its
`document` as the chip reference `proto-…?picks#scene`.

```xml
<ui-context url="http://equin.localhost:…/proto/proto-…" plugin="apps.prototypes.canvas"
  path="…" selector="…>iframe" source="…frames.tsx:98" owner="PrototypeFrame@…">
  <hint>…</hint>
  <picked-content>iframe — Working with agents — talk deck</picked-content>
  <in-frame document="proto-…?pane=floating&accent=#7c5cff#bcc-warning"
            selector="main>section:nth-of-type(3)>nav>button">
    <picked-content>button — Next slide</picked-content>
  </in-frame>
</ui-context>
```

## Design

### 1. Frame protocol + agent (`embed/frame/plugins/agent/core`)

`protocol.ts`:
- New requests: `startPick`, `stopPick` (reply `null`).
- New events in `FrameMessageSchema`:
  - `pickHover { rect | null, target | null }`
  - `pickDone { target, selector, location }`
  - `pickCancel`
- `target` is a raw `ElementDescriptor`-shaped object (`tag`, `role?`, `type?`,
  `name?`) with bounded strings. The **parent** formats it with
  `formatElementDescriptor`, so the grammar and sanitization stay owned by
  ui-context, never by content.
- `rect` is in frame-viewport CSS px, with bounded finite numbers.
- `location` is the document's `pathname + search + hash`, bounded.

`frame-agent.ts`, inside `installFrameAgent` (still self-contained):
- On `startPick`, add capture listeners on `win`:
  - `mousemove`: hit-test and post `pickHover`, rAF-coalesced. Posts null on
    `mouseleave` of the document and while ⌘/Ctrl is held.
  - `pointerdown` and `click`: `preventDefault` + `stopPropagation`, unless mod
    is held (pass-through, same as the parent). The click posts `pickDone`.
  - `keydown` Escape: posts `pickCancel`. Mod press/release re-evaluates hover.
- On `stopPick` (or the next `connect`), remove them all.
- Hit-test: a compact copy of `resolveTarget`. It seeds with `elementFromPoint`,
  descends to the deepest visible box containing the point, skips svg internals
  and empty `aria-hidden` decoration, and ignores `pointer-events`.
- The selector is a compact copy of `preciseSelector`: up to 6 segments, `#id`
  anchors, `:nth-of-type`.
- The name follows the same fallback order as `describeElement`:
  aria-label → title → placeholder → own text → shown text, cut to 60 chars.
- These copies are unavoidable: the agent is serialized with `toString` and
  can import nothing. Each copy carries a comment naming its twin.
- Nothing runs at install time, so `frame-agent.test.ts` (listeners ==
  `["message"]`) keeps passing. Lint exemptions get added to
  `agent/exempt/index.ts` only if a rule fires.

`web/internal/channel.ts`:
- Add an `onPick(listener)` route for the three pick events. Its listener set is
  cleared in `close()`, like height and activity.

### 2. The pickable-frame contract (owned by ui-context, generic)

In `primitives/ui-context/web` (a neutral leaf, so frame → ui-context adds no
cycle):

```ts
interface FramePickSession { stop(): void }
interface PickableFrame {
  start(h: {
    onHover(rect: DOMRect | null, target: ElementDescriptor | null): void; // parent viewport coords
    onPick(inner: UiContextInFrame): void;
    onCancel(): void;
  }): FramePickSession;
}
registerPickableFrame(frame: HTMLIFrameElement, p: PickableFrame): () => void
pickableFrames(): Iterable<[HTMLIFrameElement, PickableFrame]>
PICKABLE_FRAME_ATTR  // stamped on the iframe while registered
```

`ContentFrame` (`frames.tsx`):
- On each load it registers its frame with a `PickableFrame` built on its
  channel, and unregisters on the next load or on unmount.
- Mapping: parent rect = `iframe.getBoundingClientRect()` + inner rect ×
  (`rect.width / iframe.clientWidth`). This covers the canvas's CSS
  `transform: scale` and any border.
- New optional prop `pickDocument?: (location: string) => string`. It turns the
  live location into the `document` reference. The default is the frame's
  content URL origin + `location`.
- New prop `pickable?: false` for frames nobody sees: `PageProbe` (opacity 0)
  and the incoming hidden frame use it.

`PickerOverlay`:
- `FRAMES_INERT` becomes
  `:is(iframe,frame,object,embed):not([PICKABLE_FRAME_ATTR]) { pointer-events:none }`.
  Cooperating frames stay live under the pointer; every other frame still picks
  as the frame element.
- On arm, it starts a session on every registered connected frame, and stops all
  of them on disarm. Frames registered while armed are started too.
- Hover from a frame replaces the parent highlight. The parent's own mousemove
  resumes when the pointer leaves the frame. The label is
  `uiContextLabel` of the formatted descriptor.
- A frame's pick: `meta = collectMeta(iframe)`, then `meta.inFrame = inner`, then
  `onPick`.
- A frame's cancel goes to `onCancel`. Escape now works with focus inside the
  frame too.
- `ElementPicker.onPick` already takes `UiContextMeta`, so no caller changes.

### 3. Token (`primitives/ui-context/core/internal/token.ts`)

- `UiContextMeta.inFrame?: UiContextInFrame` where
  `UiContextInFrame = { document: string; element: string; selector?: string }`.
- It is excluded from `UI_CONTEXT_FIELDS` the way `element` is, and the
  exhaustiveness checks are updated.
- `UiContextMetaSchema` gains `inFrame` with bounded strings. That covers crash
  payloads and anything else that crosses the schema.
- `serializeUiContext` appends
  `<in-frame document selector><picked-content>…</picked-content></in-frame>`
  after the outer body.
- `parseUiContext` is fixed to read attributes from the **open tag only**.
  Today `get(k)` scans the whole tag, so an inner `selector` would leak into a
  missing outer one. It extracts the `<in-frame>` block before matching the
  outer body.
- `withoutUiContextUrl` also drops `inFrame.document`, because it is redacted
  like `url` for GitHub issues.
- The `picked` hint gains a sentence: the `<in-frame>` part was reported by the
  embedded document itself (untrusted).

Label and chip:
- `uiContextLabel(meta)` returns the inner element's title and kind when
  `inFrame` is set, plus `within` (the outer label's title).
- `UiContextChip` shows `within › title` in its header and tooltip. Its detail
  rows gain an "In frame" group (document, element, selector).
- Conversation names (`tasks-core/conversation-name.ts`) pick up the inner title
  for free.

### 4. Prototype reference (`apps/prototypes`)

- `files/core/variant.ts`: add `formatPrototypeQualifier({ picks, scene })`, the
  inverse of `parsePrototypeQualifier`, with a round-trip test.
- `canvas-frame-view.tsx` passes `pickDocument` through `PrototypeFrame` to
  `ContentFrame`. It builds the reference from:
  - the prototype id;
  - `useFramePicks` (resolved, defaults omitted, colors included);
  - the scene: the live `location.hash` matched against
    `documentScenes(meta).fragment`. On a match the reference gets `#name`.
    Otherwise the hash goes in as a separate `fragment="#…"` attribute on
    `<in-frame>`, so the chip grammar stays clean (an optional
    `UiContextInFrame.fragment`).
- `PageProbe` and the incoming frame pass `pickable={false}`.
- `page/plugins/prototype/prototype-block.tsx` (a prototype embedded in a page)
  gets the same `pickDocument`, if its block knows id and picks. Otherwise it
  uses the default location.

### 5. Docs

Update these CLAUDE.md files:
- `embed/frame` (channel ops)
- `frame/agent` (it now also picks)
- `ui-context` (`inFrame`, pickable frames)
- `ui-context/element-picker` (frames are no longer always inert)

## Critical files

- `plugins/primitives/plugins/embed/plugins/frame/plugins/agent/core/{protocol.ts,frame-agent.ts}`
- `plugins/primitives/plugins/embed/plugins/frame/web/{internal/channel.ts,components/frames.tsx}`
- `plugins/primitives/plugins/ui-context/core/internal/{token.ts,element.ts}`
- `plugins/primitives/plugins/ui-context/web/` (new `internal/pickable-frames.ts`, barrel)
- `plugins/primitives/plugins/ui-context/plugins/element-picker/web/components/{picker-overlay.tsx,ui-context-chip.tsx}`
- `plugins/apps/plugins/prototypes/plugins/files/core/variant.ts`
- `plugins/apps/plugins/prototypes/plugins/canvas/web/components/{prototype-frame.tsx,canvas-frame-view.tsx}`

## Verification

- Unit (`./equin test`):
  - `token.test.ts`: `inFrame` round-trip; an outer tag without `selector` does
    not take the inner one; one `UI_CONTEXT_RE` match.
  - `element.test.ts`: label `within`.
  - `variant.test`: qualifier round-trip.
  - `frame-agent.test.ts`: still installs only `message`.
- e2e: new `plugins/wish/plugins/element-picker/e2e/pick-inside-frame.ts`,
  modelled on `frame/e2e/content-probe.ts` (mints a fixture prototype with a
  choice option, a color option and a scene):
  - opens the canvas at a scale ≠ 1 and arms the picker;
  - hovers a button inside the frame: the highlight box matches the button's
    scaled rect;
  - clicks: the draft holds `<in-frame document="proto-…?…#scene"
    selector=…>`;
  - Escape with focus inside the frame cancels;
  - ⌘-click reaches the prototype;
  - a non-cooperating frame (a `ForeignFrame`) still picks as the iframe.
- Rerun the existing picker e2e scripts (`pick-inside-menu`,
  `pick-pointer-events-none`, …).
- `register_before_after` showing the chip on a prototype pick.

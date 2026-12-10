# A pick inside a DataView row names the record

## Context

The element picker's `<ui-context>` token says which plugin / slot drew an
element, never which data record it belongs to. On Home, picking an app tile's
avatar gave `plugin="primitives.data-view.icons"`, `<picked-content>span` —
nothing naming the app. The user wants this in the DataView primitive so every
row of every view supports it, whatever primitive drew the picked node.

## Design

Two halves, split along the existing boundary (ui-context owns the grammar and
the walk; DataView is a producer):

1. **ui-context — the record grammar and walk** (`web/internal/record.ts`).
   - The row element is the one every DataView view already stamps:
     `data-row-key` (a view obligation, pinned by each view's
     `paged-conformance` test, and by tree / data-table / image-studio's feed).
     ui-context names it `RECORD_KEY_ATTR`; page placeholders
     (`data-page-placeholder`) are not records.
   - **Record scope**: `useRecordScope(el, { kind, titleOf })` — the element
     that holds a set of records registers, in a module WeakMap, what kind of
     records they are and how to title one by key. No per-row work, no per-view
     change: the title is read only at pick time.
   - `collectRecord(el)`: nearest `[data-row-key]` (not a placeholder) → key;
     its nearest registered ancestor scope → kind + title. A row outside any
     scope still yields its key.
   - Token: two new `UI_CONTEXT_FIELDS` — `record` (`<kind>:<key>`) and
     `record-title`. Serialize / parse / chip popover follow by construction;
     `UiContextMetaSchema` gains them (compile-time bindings force it).
   - `uiContextLabel`: an element with no name of its own is labelled by its
     record's title before the owner / lineage fallbacks ("Chord" · Span
     instead of "Avatar").
2. **DataView — the producer** (`web/components/data-view-body.tsx`): the
   rows host (`KeepAnchorAcross hostRef`, already one per DataView) is
   registered as the scope: `kind` = the surface (`storageKey`, e.g.
   `home.apps` — greppable to its `defineDataView`), `titleOf(key)` = the
   title field's text of the row with that key among the rows handed to the
   view (title field: `primary`, else the first `label` / `identifier` kind
   field; only string / number values; else no title).

Not covered: a pick inside a row's portaled menu (outside the row's DOM); the
map view (pins are not DOM rows). Noted in docs.

## Files

- `plugins/primitives/plugins/ui-context/web/internal/record.ts` (new),
  `collect-meta.ts`, `collect-lineage-meta.ts`(no), `web/index.ts`,
  `core/internal/token.ts`, `core/internal/element.ts`, `CLAUDE.md`.
- `plugins/primitives/plugins/data-view/web/components/data-view-body.tsx`,
  data-view `CLAUDE.md`.

## Verification

- Unit: ui-context token round-trip with record fields; `collectRecord` jsdom
  test (scope + row + nested scope + placeholder); label fallback test.
- `./equin build`, then pick an app tile avatar on Home in the worktree build
  (browser MCP: run `collectMeta` on the avatar span) and show the token.

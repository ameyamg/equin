# DataView: one source per collection, every split is a view

## Context

The user clicked `+` (Add view) on Image Studio's gallery and got 7 entries
(All/Mine/From agents/Trash × Masonry/Feed). Expected: `+` creates a default
view, then the filters, type (and source) are picked inside it.

Two causes:
1. The primitive's `+` menu lists sources × types because a view's `source` is
   fixed at creation (`view-core/web/components/add-view-menu-items.tsx`).
2. Surfaces model filters as sources: Image Studio (Mine / From agents =
   `origin` scopes), Reports (6 `fixState`/`noise`/`source` scopes), Decisions
   inbox (3 `tab` scopes). Trash was a separate collection
   (`image-gen.trashed-images`).

User decisions (this conversation): one collection, views are custom filters
inside it; trashed rows excluded by default, a filter includes them; enforce
structurally; migrate Image Studio, Reports, Decisions; push.

## Design

### 1. Trash: a `trashed` filter whose absence excludes trashed rows (`infra/trash`)

Built on existing pieces (no new live mechanism):
- `serveCollection`'s `defaults: [{ unless, where }]` (network/live
  `server/internal/serve-collection.ts:290-349,1041`): a base predicate that
  drops as soon as the query's filter names `unless` — applied to window,
  groups and count.
- A virtual own field bound with `expr(sql…)` (precedent: decisions' `tab`).

New in `infra/trash`:
- core: `trashedField` — the own boolean field spec (`trashed`) a trashable
  `liveCollection` lists.
- server: `trashableServe({ deletedAt })` → `{ columns: { trashed: expr(deletedAt IS NOT NULL) }, defaults: [{ unless: "trashed", where: isNull(deletedAt) }] }`,
  spread into `serveCollection`. The one place the soft-delete predicate is
  written for a window collection.
- Semantics: no `trashed` in the filter → live rows only; `trashed: true` →
  only trashed; `trashed: false` → same as default. By-id reads (`:rows`) do
  not apply `defaults`: an id names the record explicitly, so a trashed image
  opened by id resolves (rows carry `trashed`/`deletedAt`). Documented.

Image-gen: `generatedImages` + `trashedImages` merge into one collection
(`trashed` own field, `deletedAt` picked, `trashEntryId` carried nullable,
sortable `deletedAt`). `trashedImages` deleted; readers migrated.

### 2. Sources are declared from their collection (data-view primitive)

`defineDataViewSources` contribution, live sources: `{ source: LiveDataSource, title, icon, views?, component }`
— **no `id`**: the id is derived from the source's collection key. Two
contributions over one collection get the same id → the slot's duplicate-id
throw. In-memory sources keep an explicit `id` (union type; they have no
collection). The component receives the declared `source` and may only narrow
it with host context (`.scoped` stays for pane subjects like `deploymentId`).

### 3. `+` creates the default view

- `+` is a button, not a menu: `actions.addView()` → the switcher's default
  source (else first in order), its first usable type, no filter.
- View settings popover gains a **Source** field (shown when >1 source):
  `setViewSource(id, sourceId)` row mutator in `use-views-config.ts`; a type
  the new source does not offer is coerced to its first usable type.
- Collapsed switcher's "Add view" submenu becomes the same single action.
- `AddViewMenuItems` / `availableSources` grouping removed (tests updated).

### 4. Per-view counts

Replace the `sourceCounts` prop with `viewCounts` (opt-in boolean): each chip
counts `useLive(collection, { count: true, where: scope ∧ lowered view filter })`
— one live COUNT per view, the same path `useLivePagesPaging` uses. Works on
filtered views (today `countFor` hides counts there). Requires `count: true`
on the collection (add to `reportsList`).

### 5. Per-view empty state

`emptyState` in the source bundle may be a function `({ viewId }) => ReactNode`
so surfaces keep their texts per preset view ("The trash is empty…"),
falling back to the generic one for user-made views.

### 6. Migrations

- **Image Studio**: one source over the merged images collection. Preset views
  (config `image-studio.gallery.jsonc` + `.origin` twin): All, Mine
  (`origin is studio`), From agents (`origin is agent`), Trash (`trashed is
  true`, sort `deletedAt desc`). One tile-action set: Iterate/Remix/Reference/
  Move to trash render `null` on trashed rows, Restore/Delete permanently on
  live ones; one primary component renders Iterate or Restore by row. Remove
  the `groupBy: origin` count hook (per-view counts replace it).
- **Reports**: one source over `reportsList`; views worklist
  (`fixState is any of [open, regressed]` ∧ `noise is false`), regressed,
  pending, fixed, website-visitors, all, feed. Fix stale `defaultView`.
- **Decisions inbox**: one source; views inbox (`tab is any of [needs, fyi]`),
  answered, closed. Keep `needs-count.tsx`'s inbox count working.
- Other switcher consumers (prototypes, mail, icons, deps-tree, sessions):
  adapt to the new contribution shape only.
- View ids stay the same (`;view.image-studio.gallery=all` keeps working).
  User-authored rows naming a removed source id are skipped (existing rule).

### Docs

data-view `CLAUDE.md` (Which-surface table: same records → views over one
source, not sources; multi-source section), view-core `CLAUDE.md` (source
axis), infra/trash `CLAUDE.md`, image-studio / gallery / reports / inbox
`CLAUDE.md`s and plugin descriptions.

## Execution

Opus agents: (A) trash helper + image-gen merge, (B) data-view primitive 2–5 +
other consumers, in parallel; then (C) the three migrations; then build, an
independent review, `./equin push`.

## Verification

- `./equin test` on view-core, data-view, image-gen, trash tests (updated).
- `./equin check` type-check / boundary.
- Build; on the worktree: `+` on /images creates "All · Masonry" at once;
  settings switch type and source; Mine/From agents/Trash views show counts;
  Trash view lists trashed images with Restore; Reports and Decisions views
  show counts and the right rows. `register_before_after` for the gallery.
- e2e: `decisions/inbox/e2e/answer-batch.ts` (Inbox chip count).

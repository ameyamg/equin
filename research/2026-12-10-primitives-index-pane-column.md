# Index pane as a column: `/agents` → `/agents/home/<pane>`

## Context

Clicking an id chip (e.g. a task chip) on the agent-manager Home replaces Home
instead of opening the task beside it. Home is the app's **index pane**
(`appIndex: true`, `plugins/apps/plugins/agent-manager/plugins/welcome/web/panes.tsx`):
it is reached at the bare root and never occupies a route slot. A chip opens
through `PaneChip` → `usePaneToggle` → `push` with Home's synthetic
`indexInstanceIdFor(id)` as caller; `computeOpen`
(`plugins/primitives/plugins/pane/web/pane.ts` ~2897) does not find it in the
(empty) route and builds a fresh route, dropping Home.

Wanted (user):
- `/agents` alone → Home, no URL part (unchanged).
- A push from Home → Home stays as column 1, URL `/agents/home/<second pane>`
  (e.g. `/agents/home/t/<taskId>`).

The existing escapes don't fit: `pinned` keeps the index beside EVERY route
with no URL part (wrong for agents: `/agents/tasks/t/x` opened elsewhere must
not grow a Home column); `peek` is per-target. The route must *record* that Home
is there.

## Design — an index pane may declare its column segment

One opt-in field on `Pane.define` for index panes: `column: "home"` — the URL
part the index wears **when it stands as a column beside other panes**. At the
bare root it still has none.

1. **Type / registry** (`pane.ts` `PaneInternal`, `Pane.define`, registry sync
   invariants ~380, `IndexPaneHasNoColumn` ~3702): `column?: string` allowed only
   with `appIndex: true` (type error otherwise). Registry sync asserts the
   segment is a single literal, not clashing with a sibling root segment of the
   same app.
2. **Route slot**: the index pane may now appear as a route slot, ONLY at the
   head and ONLY when followed by another slot. Its slot reuses the index
   instance identity (`instanceId: indexInstanceIdFor(id)`, uuid `index:<id>`),
   so going `/agents` → `/agents/home/t/x` does not remount Home (draft, scroll
   kept).
   - `buildRouteUrl` (~947) writes `column` for that slot.
   - URL parse/match: a head segment equal to the app index's `column` resolves
     to the index slot.
   - Normalization: a route that is just `[indexSlot]` is the empty route
     (bare root) — so closing the second pane returns to `/agents`, never
     `/agents/home`.
3. **`computeOpen`** (~2895): when the caller instance is
   `indexInstanceIdFor(index.id)` of an index with a `column`, and the mode is
   `push` (incl. ⌥-insert), treat the current route as `[indexSlot]` with the
   caller at 0 — then the normal relative push applies (`prefixHosts`,
   `relativeHead`). Verified with the task route: `[home, task-detail]` →
   `/agents/home/t/<id>` (tasks-root carries no params so the relative chain
   drops it). `swap` from Home keeps today's behaviour (fresh route); `root`
   unchanged. An index without `column` is unchanged (fresh route), so the other
   14 index panes behave exactly as today.
4. **Matching / rendering** (`usePaneRoute` ~4925, `chainSlots` ~2603 skip of
   index ancestors): the index slot renders through the normal route match; the
   `indexBeside` prepend is skipped when the route already heads with the index
   slot (no double Home). `chainSlots` still skips the index as an *ancestor*.
5. **Close**: closing Home's column (its header close, if any) drops the slot
   and keeps the rest re-chained from scratch (`chainSlots(…, {fromScratch})`)
   → `/agents/tasks/t/<id>`. Closing the task → `[indexSlot]` → normalized
   to `/agents`. `usePaneToggle`'s "current" detection already works once Home
   is a real slot.
6. **Adopt**: `welcomePane` gains `column: "home"`. No other app changes (can
   be adopted per app later, e.g. Pages).
7. **Docs**: pane `CLAUDE.md` section on index panes (`appIndex` / `pinned` /
   `peek` / `column`), the field's doc comment, and the error message at ~2845
   pointing at `column` as the way to stand beside.

## Tests

- `plugins/primitives/plugins/pane/web/__tests__/app-index.test.tsx`: new cases
  — push from an index with `column` → `[index, target]`, URL `/app/home/item/x`;
  same index instance id (no remount); closing the target → `[]`; URL
  `/app/home/item/x` parses back to the same route; `/app/home` alone
  normalizes to bare root; an index WITHOUT `column` still builds a fresh route.
  Existing "refuses a push of the index itself" stays.
- `open-pane-link.test.tsx` "no caller"/"caller no longer in route" cases must
  stay green (the special case keys on the index's own instance id only).
- `use-pane-toggle.test.tsx`: a chip in the index column is "current" while its
  pane is open; second click closes back to `/agents`.

## Verification

- `./equin test plugins/primitives/plugins/pane` and `./equin build`.
- On the worktree build: `/agents` → click a task chip in Home → Home stays left,
  task opens right, URL `/agents/home/t/<id>`; reload keeps it; click the chip
  again → back to `/agents`; draft in the Home prompt survives the open.
- `register_before_after` for the user.
- `plugins/.../e2e/app-index-sweep.ts` still green.

## As built (differs from the design above)

Instead of letting the index pane itself take a route slot, the column is a
SEPARATE pane declared `Pane.define({ columnOf: indexPane })` (param-less,
parent-less segment `home`), the existing "own segment, same body" pattern
(`pagesTreePane`) made first-class. `computeOpen` seeds `[column]` for a
right-push (⌥-insert included, peek targets excepted) whose caller is the
index instance at the bare root; `setRoute` normalizes a route of only the
current app's index column to `[]`. Registry sync checks one column per index,
same app. The cost: Home remounts when the column takes over (its draft is a
kept store, so nothing is lost).

# Exposure write rate is the exposure's claim, not a collection mode

Task: task-1796764292-9u9i7h. Asked by the user, as the clean end state of
task-1796748645-wrl60v (commit 25663057d2). Follows
`research/2026-12-08-global-conversation-progress-on-the-row.md` §2, which this
replaces.

## Context

To draw the conversation progress ring from the Queue's rows, 25663057d2
added a third `baseExposures` mode in `network/live`:

- An exposure declares `pushedSets: { reason }`.
- A collection declaring `baseExposures: "pushed-sets"` folds only those
  base exposures. It folds them through `pushedExposes`, outside its queryable
  `exposes`.

Why that is easy to get wrong:

1. **Two lists on the server must stay apart.** `exposes` is what a query may
   name, `pushedExposes` is what is folded. Mixing them up already caused a 500
   on `conversations-gone.v2`.
2. **One field, two behaviours.** Progress is a full field in History and All
   conversations, but on the Queue it can't be sorted or filtered by.
3. **The claim is unchecked.** A hot exposure declaring `pushedSets` would push
   a diff per write to every tab, and nothing would notice.
4. **The ring can crash.** `useProgressFor` (and the supervisor check) read the
   row whenever it has `$columns`, and throw on a missing slice. A future
   conversation list with `related: task` and `baseExposures: false` would
   crash it.

**Outcome.** Write rate is the exposure's fact. Whether a collection folds an
exposure is derived from both declarations by ONE predicate. That predicate is
read by the server fold, the query codec and the client's derived fields. A
forgotten hot declaration is reported at runtime.

## Design

### 1. The exposure declares that it is write-hot

`defineExtensionShape({ exposes: { …, writeHot?: { reason } } })` replaces
`pushedSets`. `EntityExposure.writeHot: { reason } | null`, with an empty reason
refused. The default flips: an exposure is assumed cold, and the hot one says so.

- `conversations/usage` declares it: it is upserted on every transcript append.
  On main, 2026-12-08, that was 148 change-feed writes in 39 min; every other
  `*_ext_*` table had ≤ 22.
- `conversation-progress` drops `pushedSets`. It is an ordinary exposure.

### 2. A collection knows whether it pushes every write

`LiveRowsCollection.pushesEveryWrite: boolean` is derived at declaration:

- `true` for an `all` set, or for a collection declaring `preload` (other than
  `"none"`). Every client holding it gets a diff per row write.
- `false` otherwise: a non-preloaded window, or lookup-only.

`pushedExposes` and the `"pushed-sets"` mode are deleted. `baseExposures` is
back to `false | undefined` ("this list's rows are not the entity's list rows";
none of the ~60 remaining sites is about write rate — checked, see below).

### 3. One predicate

`foldsExposure(collection, exposure)` in network/live core:

```text
reaches(collection.exposes, exposure.parent) && !(collection.pushesEveryWrite && exposure.writeHot)
```

It is read by:

- **The server fold** (`server/internal/exposure-folds.ts`, `exposureFolds`):
  it skips an exposure the predicate refuses. Every folded set is queryable
  again: no `queryable` flag, one list.
- **The union's arms** (`serve-union.ts`): they fold through the same
  function, with the union collection's flag.
- **The query codec** (`core/internal/query-codec.ts`): the spec carries
  `pushesEveryWrite`, the exposed owner carries `writeHot`. A query naming a
  write-hot exposure's column on a pushed collection is refused, as a column of
  an unreached entity is.
- **The client's derived fields** (`data-view/web/internal/derived-fields.tsx`)
  and the live-field check (`live-fields.ts`): a list never offers a field its
  rows don't carry.

So the queue collections drop `baseExposures`. Progress and every other cold
exposure fold and are queryable everywhere. Usage stays off the queue's three
sets, and stays on History and All conversations, which are not preloaded.

### 4. The ring reads what the row carries

`LiveExposedColumns.carried(row): R | undefined` reads the slice when present.
`undefined` means this row's list does not fold the exposure. This is sound
because the server puts every folded set on every row (`encode-row.ts`,
`foldColumns`), so whether the slice is present is decided by the predicate.

`useProgressFor` and `useIsSupervisorConversation` read
`carried(row) ?? by id`. No list can crash them. `read` (which throws) stays
for callers that know their collection folds the exposure.

### 5. Runtime report: a cold claim that is not

A forgotten `writeHot` is not something tsc can see: the rate is a fact about
production. The guard is runtime, in the spirit of `live-set-over-budget`.

- `query-resource/core` gains `watchPushedFold({ table, slice, collection })` and
  `notePushedFoldWrite(table, at)`, plus a `pushedFoldWriteHotSink`
  (`defineReportSink`).
- The server registers each fold of a `pushesEveryWrite` collection
  (`serve-collection.ts`, `serve-all.ts`; the table is the exposure's slice).
- `change-feed`'s `routeChange` notes each live (non-replay) change's table.
- Past `PUSHED_FOLD_WRITE_BUDGET` (30 writes in a 10-minute sliding window,
  about one every 20 s sustained), it emits once per window per table, naming
  the table, the collections folding it and the count.
- A new `reports/plugins/pushed-fold-writes` drains the sink. It is modelled on
  `live-set-budget`: one report per table, debounced, and the task says to declare
  `writeHot` or explain the burst.

The guard is labelled `No flaw:` the write rate is a runtime fact that no
declaration can prove.

### What else relied on `baseExposures: false` for write rate

None of the other sites. I checked every `baseExposures: false` site's
comment and entity. The conversation entity has two exposures (progress,
usage), and only the three queue sets kept usage off for its write rate. The
rest are rows that are not the entity's list rows (page blocks, follow targets,
referents, attachment links, rosters with a pinned wire row). They keep `false`.

## Files

- `network/live/core/internal/{live-fields,live-collection,query-codec,exposed-columns,serve-on,row-kind}.ts`
- `network/live/server/internal/{exposure-folds,serve-collection,serve-all,serve-union}.ts`
- `network/live/plugins/query-resource/core` (the watch and the sink)
- `network/live/plugins/change-feed/server/internal/route-change.ts`
- `infra/entity-extensions/core/internal/exposure.ts`
- `primitives/data-view/web/internal/{derived-fields.tsx,live-fields.ts}`
- `conversations/plugins/{usage,conversation-progress}`, `supervisor-done-count`
- `tasks/tasks-core/core/resources.ts`
- `reports/plugins/pushed-fold-writes` (new)
- Docs: live `CLAUDE.md` / `DESIGN.md`, entity-extensions.

## Verification

- Tests: `serve-collection-exposed.test.ts` rewritten. A pushed set omits a
  write-hot exposure and folds and queries a cold one. A non-pushed window folds
  both. The codec refuses a hot column on a pushed set. The client's real
  `conversations-gone.v2` query still encodes.
- The watch: a unit test of the window and the once-per-window emit.
- `use-progress.test.tsx`: a row without the slice reads by id, with no throw.
- `./equin build`. In the app, the Queue, Done and History lists load and draw
  the ring, and the sidebar holds no `conversation-progress:rows`
  subscription.

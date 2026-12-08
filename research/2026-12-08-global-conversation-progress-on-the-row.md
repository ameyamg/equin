# Conversation progress on the row, not a per-row read

Task: task-1796748645-wrl60v. Asked by the user ("When I scroll, the row circle status do not appear instantly but only with a lag. Why?", then picked "plan moving progress onto the row as an exposed field").

## Context

The sidebar Queue row's progress ring (`conversation-progress/web/components/progress-bar-row.tsx`, an `Item.Chips` contribution) is not part of the row. It reads two things per row:

- `useLive(conversationProgressRows, { id })`: the phase.
- `useIsSupervisorConversation(conv)` (`conversation-view/plugins/supervisor-done-count`): `conversationsById` `{ id }` for `mandateRef`, plus `taskMandates` `{ id }` and `mandateDefinitions`.

Since D27 (`a670deb4b4`), a read inside a list row is held while the row is off screen (`live-state/web/row-read-scope.tsx`). It is batched per collection over the rows on screen (`network/live/web/internal/row-batch.tsx`). "On screen" is published 250 ms after scrolling stops, or every 1 s at most while scrolling (`data-view/web/internal/use-visible-row-keys.ts`). Then a new `{ ids }` tuple loads from the server. Until it answers, the ring renders `null`. A row that unmounts and comes back starts over (the batch drops its answer).

So on every scroll the ring appears 0.25–1 s plus one round trip after its row. The status dot and the task short title have no lag because they ride the row: the dot is a row field, and the short title is a task exposure in `$columns`.

**Outcome:** the ring is drawn in the same frame as its row, with no per-row read for it in any list.

## Design

The plan has two parts:
- **Part A:** the ring's data rides the row.
- **Part B:** the general DataView fix.

Part A is complete even without Part B. Part B helps every list.

## Part A: progress on the row

### 1. Progress becomes an exposure of the conversation

In `conversation-progress/core/internal/schemas.ts`, `conversationProgressShape` gains:

```ts
exposes: {
  parent: conversationsEntityRef,
  name: "progress",
  fields: { phase: {} },
  presence: …,            // side row exists → "no phase yet" stays distinct from the "research" default
  pushedSets: { reason: "at most 4 writes per conversation lifetime (phase only advances)" },  // §2
},
```

- `server/index.ts` contributes `LiveColumns.Expose(conversationProgress)`. Same pattern as `tasks/plugins/task-title` (`taskShortTitleShape` + `LiveColumns.Expose(tasksShortTitle)`) and `conversations/plugins/usage/core/shape.ts`.
- Export `conversationProgressColumns = exposedColumns(conversationProgressShape.exposure)`.
- `conversationProgressRows` (the lookup collection) stays. The header toolbar bar (`progress-bar-toolbar.tsx`) and chips drawn outside a list read it. Their rows come from `conversationsById`, which is lookup-only and folds no exposure, so they carry no `$columns`.
- Write rate is measured from code, not assumed. `progress-watch.ts` `advance()` upserts only when the phase moves forward, and `push-job.ts` writes once on push. So there are at most 4 writes per conversation.

### 2. Folding a cold base exposure into a set that opts out of hot ones (the `network/live` API change)

The three queue collections in `tasks-core/core/resources.ts` (`conversationsActive`, `conversationsSystem`, `conversationsGone`) declare `baseExposures: false`. The comment explains why: usage upserts on every transcript append, and folding it into a boot-preloaded set would push a diff to every client per append. That flag is all-or-nothing.

tasks-core cannot name conversation-progress: it is lower in the graph, so that would be a cycle, and it would break the collection–consumer rule. So **the exposure declares whether it may ride pushed sets, and the collection asks only for those**:

- `defineExtensionShape({ exposes: { …, pushedSets?: { reason } } })` (entity-extensions core): this exposure is write-cold enough to be folded into a boot-preloaded / `all` set. The reason is required, and it is a claim about write rate.
- `LiveFieldsSpec.baseExposures?: false | "pushed-sets"` (`network/live/core/internal/live-fields.ts`). `"pushed-sets"` folds only base exposures declaring `pushedSets`. `false` is unchanged.
- The server fold (`network/live/server/internal/exposure-folds.ts`) filters the `base` alias by the flag. `related` folds are untouched.
- The default is safe: an exposure that doesn't declare `pushedSets` (usage, and any future hot one) never reaches the queue.
- The three queue collections switch to `baseExposures: "pushed-sets"`, and their comment is rewritten. Nothing else changes: the ~60 other `baseExposures: false` sites keep their meaning.
- Live CLAUDE.md (*Exposed fields*) and the `baseExposures` doc comment get the new mode.

The History list and All conversations (`conversations.history.v2` / `allConversations` in `all-conversations/core/internal/collection.ts`, not preloaded) already fold every base exposure, so they get the phase for free. Side effect: "Progress" becomes a field those lists can sort, filter and group by. The exposed `phase` field needs a label, and its options come from `PHASE_LABELS`.

### 3. The ring reads the row when the row carries it

`ProgressBarRow` and `useIsSupervisorConversation` take the row's data when it has `$columns`, and the point reads otherwise:

- Add `$columns?: ContributedColumns` to `ConversationItemConv` (`conversation-ui/plugins/item`). It is already present at runtime on queue and History rows, which spread `row` into `conv`.
- `useProgressFor(conv)`: if `conv.$columns` is present, read the phase with `conversationProgressColumns.read(conv)`. That read **throws** if the list's server half didn't fold the slice, so a missing fold is loud and never a silent fallback. The point read is called as `useLive(conversationProgressRows, { id: hasColumns ? null : conv.id })`: a null id reads nothing, and the hook order stays fixed.
- Supervisor check from the row: `mandateRef` is already carried on queue rows. The task mandate already rides `$columns.mandate` through `related: { task }` (`taskMandateShape` exposes `mandateId` / `sourceTaskId`). So `useIsSupervisorConversation` reads both from the row when `$columns` is present, and uses its current `{ id }` reads otherwise. `mandateDefinitions` is one global read, not per row.
- `SupervisorDoneCount` (a grouping read, supervisors only) is unchanged and still lags for those few rows. It's noted as a follow-up, not fixed here.

## Part B: the general fix, a row's reads land before the row is seen

Part A removes one read. Every DataView row that reads its own data still lags: `rowRead` fields, chips, avatars, a `renderRow`'s own `useLive`. The causes are in the shared machinery:

- `use-visible-row-keys.ts`: "on screen" is the strict viewport, published 250 ms after the last crossing, or every 1 s (`MAX_WAIT_MS`) while scrolling continues.
- `row-batch.tsx`: each set change is a new sorted `{ ids }` tuple, loaded whole, and the old one is released at once. The batch forgets an id when its row leaves (`answers.delete`), and a member's own memory dies when it unmounts.

### B0. Measure first (perfs-investigation: split the cost)

Add a `clientLog` channel `row-reads` with two entries per row read:
- row drawn → row published as on screen (the settle cost);
- published → first answer (the round trip and the load of the whole `{ ids }` tuple).

Measure on the sidebar Queue and on the file explorer (a `rowRead` list) with slow scrolling, a fling, and scrolling back. These numbers decide which of B1–B3 land, and with which constants. If the load of a whole re-keyed tuple dominates, that becomes its own item (stable chunks, so that adding one id doesn't reload the others) before anything else.

### B1. Read margin: a separate "near" set for row reads

- `useVisibleRowKeys` returns a second set, `nearKeys`: rows within a margin of the viewport, from a second watcher on the same enrolled rows with `rootMargin` = the virtual list's `OVERSCAN_PX` (320 px, `virtual-rows.tsx`). A wider margin would cover rows that aren't mounted, so this is shared as one constant, not duplicated.
- Only row reads follow it: `data-view-body.tsx` feeds `rowsOnScreen` (→ `RowReadsHost` / `LiveRowsHost`) from `nearKeys`. Pages (`pagingKeys`) keep the strict set, so paging behaviour is unchanged.
- The bound stays a bound: subscriptions ≤ the rows within viewport + 2 × 320 px, never the list's length. The D27 test (`row-scope.test.tsx`) is updated to this bound.

### B2. Row reads publish on a throttle, not a debounce

- The near set publishes at most every `ROW_READ_PUBLISH_MS` (~200 ms, from B0), leading and trailing. It doesn't wait for scrolling to stop, and it doesn't use the 1 s cap.
- With B1's margin, a row is usually read before it appears.
- A fling still reads at most ~5 sets per second, each bounded by B1, so it doesn't read every row it passes.
- The strict set used for paging keeps its debounce.

### B3. A row coming back shows its last answer at once

- `RowBatch` keeps a released id's last answer in a bounded LRU (e.g. 1,000 ids per list, not a time limit) instead of deleting it. A member that mounts or comes back draws it immediately and is refreshed when its tuple answers.
- This is the same rule the member already applies while it is held ("keeps the last answer it drew"), extended across unmount. It is a known earlier answer, live again within one round trip, never a made-up value.
- A row that was never read still starts as `loading`. B3 only helps rows you scroll back to.

### Order and what decides it

B0, then B1 and B2 together (one change to `useVisibleRowKeys` and its consumer), then B3. Part A lands independently.

Files: `plugins/primitives/plugins/data-view/web/internal/use-visible-row-keys.ts`, `web/components/data-view-body.tsx`, `web/internal/row-reads.tsx`; `plugins/network/plugins/live/web/internal/row-batch.tsx`; `plugins/primitives/plugins/virtual-rows/web/internal/virtual-rows.tsx` (export the overscan constant); data-view and live CLAUDE.md (*Per-row reads*, *Reads in a list row*).

Verification:
- Unit: `visible-rows.test` (the near set includes rows within the margin, publishes on the throttle, and the strict set is unchanged); `row-scope.test.tsx` (the new bound); row-batch (an LRU answer is drawn on remount, and evicted past the cap).
- e2e, on this build: the B0 log before and after on the same scrolls. Pass condition: on a slow scroll, the ring and the `rowRead` cells are present when the row enters the viewport, and the subscription count stays within the B1 bound.

## Critical files

- `plugins/conversations/plugins/conversation-progress/core/internal/schemas.ts`, `core/index.ts`, `server/index.ts`, `web/internal/use-progress.ts`, `web/components/progress-bar-row.tsx`
- `plugins/conversations/plugins/conversation-view/plugins/supervisor-done-count/web/components/supervisor-done-count.tsx`
- `plugins/conversations/plugins/conversation-ui/plugins/item/web/…` (the `ConversationItemConv` type)
- `plugins/infra/plugins/entity-extensions/core/…` (the `pushedSets` field on `exposes`)
- `plugins/network/plugins/live/core/internal/live-fields.ts`, `live-collection.ts` (spec type), `server/internal/exposure-folds.ts`, `CLAUDE.md`
- `plugins/tasks/plugins/tasks-core/core/resources.ts` (the four queue collections)

## Verification

- Unit (`network/live`): with `baseExposures: "pushed-sets"`, a base exposure that declares `pushedSets` is folded and one without it isn't. `false` still folds none, and `related` is unchanged. Extend `server/internal/serve-collection-exposed*.test.ts`.
- Unit (conversation-progress): a row with `$columns` renders the ring without subscribing `conversation-progress:rows`. A row without `$columns` reads by id. A `$columns` row missing the slice throws.
- `./equin build`, then an e2e in the sidebar: scroll the Queue/Done list and check each row's ring is in the DOM in the same frame the row mounts. Count `conversation-progress:rows` subscriptions: 0 from the sidebar.
- Boot snapshot size of `conversations-active.v2` before and after (it should grow by one small slice per row, about 40 rows).
- `register_before_after` with a scroll recording.

## Follow-ups (not in this change)

- The other `Item.Chips` with per-row reads (decisions count, dependent count, preprompt, op-status) lag the same way. Each could become an exposure.
- `SupervisorDoneCount`'s grouping read per supervisor row.

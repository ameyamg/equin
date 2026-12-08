# A list row batch keeps its loaded ids in place: stable chunks

Task: task-1796764299-chucl5, asked by the user as the follow-up of
task-1796748645-wrl60v (commit 25663057d2,
`research/2026-12-08-global-conversation-progress-on-the-row.md`, Part B).

## Context

A DataView list batches its rows' `useLive(c, { id })` reads into
`useLive(c, { ids })` per collection (`plugins/network/plugins/live/web/internal/row-batch.tsx`,
`RowBatch` / `LiveRowsHost` / `BatchRead`). Today the ids are ONE sorted list
per collection, chunked by position at `maxIds`. Every change to the wanted set
makes a new tuple, which the server loads whole, and the old tuple is released.

Since 25663057d2 the set follows the near set (viewport ± 320 px), republished
every 200 ms while scrolling, so nearly every publish reloads every id still
wanted. Measured with `data-view/e2e/row-read-lag.ts` on the Queue: slow
scroll down reloaded 4,666 ids for 405 new, slow scroll back up 9,856 for 3.

**End state:** adding or removing ids never reloads an id that is loaded and
still wanted. The D27 bound still holds: what a list subscribes is bounded by
the rows near the screen, not the list's length.

## Why not something else

- **Patch a subscription's membership on the wire** (`ids += x`): the right
  primitive only if many readers need it. It touches the protocol, the
  runtime's point membership, the client cache and the epoch handoff, which
  is too much for one batch. The client-side layout below gets the same
  result for this reader.
- **One `{ id }` subscription per id**: never reloads, but a list's first
  mount becomes N loads instead of one. That loses what D27 batched.
- **Hash buckets** (id → bucket k): one publish adds ids to most buckets, so
  most buckets reload. Not stable.

## Design: arrival chunks

Per collection, the batch holds a list of **chunks**. Each chunk has a stable
slot key and a set of member ids, which is its `{ ids }` tuple (sorted, so
the tuple is canonical). An id belongs to at most one chunk.

- **Want (count 0 → 1)**:
  - If the id is still a member of a chunk (released earlier, not yet
    dropped), it becomes live again in that chunk. That is no new tuple.
  - Otherwise it joins the collection's **open** chunk: the newest chunk,
    while none of its tuple's answers has landed yet (it has loaded nothing,
    so changing it reloads nothing) and it holds fewer than `maxIds` ids.
  - If there is no open chunk, a new chunk opens. So all the ids wanted in
    one commit (one near-set publish) share one new chunk, and one load.
- **Release (count 1 → 0)**: the id stays a member of its chunk (dead), so
  the chunk's tuple does not change. A chunk whose members are all dead is
  dropped, and its tuple is released.
- **Bounds** (this is what keeps D27):
  - *Dead ids:* if a collection's dead members exceed
    `max(live, DEAD_SLACK)`, compact it. Take the chunk holding the most dead
    ids, drop it, and re-home its live ids into the open chunk (or a new
    one). Those few ids reload: that is the price of the bound.
  - *Chunk count:* when a new chunk would push a collection past
    `MAX_CHUNKS`, the sealed chunk with the fewest live ids is folded into
    the new one, which reloads its live ids too.
  - So the ids subscribed are at most `2·live + DEAD_SLACK`, and the tuples
    at most `MAX_CHUNKS` per collection.
- **Rendering**: `wantedNow()` lists `{ collection, slot, ids }` per chunk.
  `LiveRowsHost` keys each `BatchRead` by its slot. A chunk whose ids grow
  while open keeps its component, and only its tuple changes.
- **Sealing**: `publish` marks a chunk answered when its tuple's result is
  not `loading` (ready, or error). From then on it is sealed.
- Answers, kept answers, the released LRU and `useBatchedRow` are
  unchanged. A dead member's publish is skipped, as today ("A member released
  meanwhile wants no answer"). A re-homed id keeps its answer while its new
  tuple loads (publish `loading` keeps a known answer).

In normal scrolling, ids enter and leave the near set in runs of adjacent
rows, so a chunk's ids leave together and the chunk drops whole. Scrolling
back over rows that left recently revives them in place with no load at all.
Reloads happen only when a bound is hit, and the `row-reads` log counts them
as before (`reloaded`).

Parameters (constants in row-batch.tsx, tuned on the e2e):
`MAX_CHUNKS = 16`, `DEAD_SLACK = 32`.

## Files

- `plugins/network/plugins/live/web/internal/row-batch.tsx`: the chunk layout
  in `RowBatch`, `BatchWanted` gets `slot`, `LiveRowsHost` keys by slot, and
  `chunksOf` is removed.
- `plugins/network/plugins/live/web/__tests__/row-scope.test.tsx` (or a new
  `row-batch-chunks.test.ts` beside it):
  - adding an id to a sealed set leaves the old tuple as is;
  - removing an id keeps the tuple;
  - a revived id causes no new tuple;
  - the dead bound compacts;
  - the chunk cap folds the smallest chunk.
- `plugins/network/plugins/live/CLAUDE.md`, *Reads in a list row*: describe
  the chunks.

## Verification

- `./equin test plugins/network/plugins/live/web plugins/primitives/plugins/data-view`.
- `./equin build`, then `./equin run plugins/primitives/plugins/data-view/e2e/row-read-lag.ts --only queue`
  before (baseline build of 25663057d2) and after. Report ids reloaded vs new
  and seen → answered for each scroll phase, which must not regress.
- An independent opus review of the diff.

## As landed

Review fixes, from an independent opus review of the diff:
- **Revive in place:** an id revived in a live chunk re-derives its answer
  from the chunk's last result. Before, it relied on the released LRU, which
  can evict it, leaving the row loading until the tuple changed.
- **Sealing:** `publish` takes the chunk's slot. A chunk is sealed only by an
  answer over all of its members, so a late answer for a smaller tuple no
  longer seals a grown chunk.
- **Overflow:** more than `MAX_CHUNKS × maxIds` ids wanted at once throws.
  Before, the fold could loop forever.

`MAX_CHUNKS` is 16. At 8, slow scrolls (about 3 ids per chunk, about 40 near
rows) folded on almost every publish: 374 held ids reloaded on slow back-up,
against about 170 at 16.

The `row-reads` tuple line now also carries `revived`: ids answered only by a
kept answer, which no tuple reads. Loading those is not a reload of a held id,
and the e2e prints it.

### Measured

Queue, `data-view/e2e/row-read-lag.ts --only queue`. The A/B ran on one
build, the old and new batch switched per page load by a temporary flag (not
landed), three interleaved rounds per arm, host load average 7–10.

"Held reloads" are ids loaded again minus revived ids.

| Phase | Held ids reloaded, old | Held ids reloaded, new | New ids per run |
|---|---|---|---|
| Slow down | 4,197–4,289 | 48 | 376–550 |
| Fling | 810–1,910 | 0–7 | 181–363 |
| Slow back up | 10,210–10,386 | 166–204 | 0–162 |

- **Ids per tuple** (p50): 33–38 old, 2 new.
- **Tuple load** (p50): 5–13 ms old, 3–5 ms new.
- **Seen → answered, slow down** (p50 per run): old 130 / 126 / 71 ms, new
  71 / 95 / 131 ms. The p90s overlap.
- **Slow back up:** every row answered before it was seen, in both arms.
- **Wanted → answered** (p50 per run): old 50 / 8 / 9 ms, new 17 / 14 / 51 ms.

No arm wins on latency beyond run-to-run noise. The Queue's length changed
between runs, so each run scrolled different rows.

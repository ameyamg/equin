# op-rate

The **profiler-diff monitor**. Per-call latency (`slow_ops`) misses a
**fast-but-hammered** op; call count alone misses an op that is individually slow;
and neither sees **count×cost** — an op whose per-call time × call volume burns
serious wall-clock. This plugin closes both blind spots from **one** cheap
scheduled job that diffs the runtime profiler each tick, filing everything into
the existing reports engine (the same surface that captures crashes and
queue-health), modeled byte-for-byte on `debug/queue-health` (durable signal →
`ReportKind` → deduped report via a cheap per-worktree scheduled `defineJob`;
investigation task filed on demand). It
points at the **cause** (the hot / over-budget op) instead of only the **blast
radius** (the collateral slow spans).

## What it monitors

One cheap scheduled monitor job (`debug.op-rate-monitor`) samples
`getRuntimeProfile()` per tick and diffs each op's cumulative counters against the
previous tick along **two** axes — `count` (op-rate) and **own time**
`selfTotalMs` (op-time) — plus each gate's metered waits (`gates`), firing
reports only when an op's calls leave its own usual range (op-rate) or a
per-kind budget trips (op-time).

**op-time judges work, never waits.** An op's own time is its wall minus its
gate waits, declared holds (a delivery's `throttle-hold`) and child executions
(each child is judged under its own kind). Summing wall time charged every wait
as slow work: `push deliver:queue-health.pulse — 37.8s/window` was 507 of every
515 ms its own declared throttle, and the `sub *:rows` alarms were read-admit /
read-coalesce queueing with ~1 ms of own work. The waits are not dropped: each
gate's queue/io waits are metered once per wait by the recorder and judged here
against `waitMsPerWindow` as `op-time` with `kind: "wait"`, `label: <layer>`
(fingerprint `op-time:wait:<layer>`), carrying the gate's holders at the trip —
congestion reported once, against what held it. A per-op report carries
`wallMsInWindow` beside its own `msInWindow` for context.

**A latency leaf is never summed.** A latency leaf's own part (`bg
watch-delivery:<backend>`: the OS's delivery lag; `push deliver:<key>`: the
staleness of a delivery) is not in `selfTotalMs` (the recorder sums it in
`latencyTotalMs`), so it reaches neither a per-op op-time trip nor a rollup.
It is judged per call by slow-ops' latency bar, and the watch-delivery lag's
distribution is kept by the latency ledger.

**A queue gate is judged on the sum, an `io` layer on the union.** On a queue
gate (`read-admit`, `db-acquire`) each waiter is an op that lost its own wait,
so the waits sum. On an `io` layer (a child process `spawn:<program>` /
`git:<subcommand>`, the disk `fs-*`, a worker `worker:<daemon>`) concurrent
waits are parallel work, so the gate is judged on their union — the wall time
the layer's work was outstanding (`GateMeter.busyTotalMs`); the report carries
the sum as `summedMsInWindow`, for context. Summing charged a job's parallel
lanes once each: main's healthy fsmonitor pass (11:00 UTC 2026-11-23, 78 git
children four at a time) ran 19.7 s of wall and summed 75.9 s, past the 60 s
budget (report-1795138817-crebd9). Replayed over the 58 traces of 2026-11-21/22
the sum fired on, the union (a lower bound from each trace) was 9–56 s for
single passes, and 62–117 s for the five worst windows where fsmonitor passes
overlapped (four at once): the union still fires on those. It misses the milder
overlap windows (41–56 s), whose real cost was duplicated git (a few CPU-s)
and the passes' lock failures, which the job's failure report already files.

- **`op-rate`** (variant `warning`) — an op (`${kind}:${label}`) called far more
  than it usually is in that kind of window (see *op-rate judges each op against
  its own history*). **One report per distinct hot op** (fingerprint
  `op-rate:<kind>:<label>`), so each over-called op gets its own report pointing
  straight at the cause.
- **`op-time`** (variant `warning`) — the aggregate-time (count×cost) twin. Two
  shapes discriminated by `label`:
  - **per-op** (`op-time:<kind>:<label>`) — one op consumed more than its per-kind
    **ms budget** (`kindMsBudget`) within the window. Carries both `msInWindow` and
    `callsInWindow` so the renderer states the rate×cost decomposition ("N calls ×
    ~M ms avg"). Each per-op trip also calls `captureTrace({ kind: "op-time", … })`
    (normal engine admission) to grab the coherent-instant flight window — what was
    in flight *while the op burned time* — and stamps the returned `traceId` into
    the report `data`, so the KindView / renderTask can deep-link the evidence
    (Debug → Slow Events). This is the second `captureTrace` call site, proving the
    generic trigger API beyond slow-ops.
  - **rollup** (`op-time:rollup:<kind>`) — the sum of a kind's per-op ms deltas
    exceeded `budgetMs × rollupFactor`, catching cost smeared across many labels
    each under its own per-op budget. `data.topLabels` carries the top-10
    contributors by ms delta. No single op to point at, so no trace.

The delta/rollup arithmetic is extracted into the pure, unit-tested
`server/internal/op-time-math.ts` (`windowDelta`, `computeRollup`, `gateTrips`); the job owns
only the module-level baseline maps and report emission.

### Which instance, and what is no call

- **A report names the busiest instances.** The recorder counts each label's
  records per `SpanDetail.variant` (`Aggregate.byVariant`, the 32 busiest per
  label — Space-Saving, so a busy variant is never lost to a full table); the
  monitor diffs them per tick and an op-rate report carries the window's five
  busiest (`topVariants`, three in the message): a watcher's folder, a
  loader's params. Added after report-1795708200-s5gx10 came back with only a
  count — the folder (a children watch of `/private/tmp`, where every
  `spawnCaptured` made and removed an `sg-spawn-*` dir, ~500 events a
  minute, until infra/spawn moved to one scratch folder per process) was found by hand in Background activity.
- **A report says whose the calls were.** The serving backend runs each
  request and each socket message in a client scope (server-core's
  `runAsClient`, keyed by request-origin's `requestClientKey`: `user` or
  `agent:<source>` — the agent mark an automated browser stamps; its live
  socket, dialed from a SharedWorker that carries no context headers, takes
  the page's mark as a query parameter, `agentMarkedSocketUrl`), and the
  recorder counts each label's records per client (`Aggregate.byClient`,
  Space-Saving like variants; records for no client exactly, as
  `noClientCount`). Only a root `http` / `sub` entry reads the scope; every
  other entry takes its parent's, so a watcher or timer a subscription starts
  (which keeps that request's async context for as long as it lives) runs for
  no client. An op-rate report carries the window's `byClient`: the five
  busiest clients (`browser` / `agent` with its source, `user`), `unknown` — the calls
  run for no request or socket (a job, a watcher, a push cascade), measured,
  never folded into `user` — and `other`: the rest, including the calls of a
  client the bounded table evicted before the tick. `user` means no agent
  mark: a person's tab, or a client stamping none (the CLI, an MCP tool's
  own fetch). A run another caller joined (a coalesced read) counts for the
  client that started it. Added after report-1796474100-1xyykn: every boot
  loader called ~105× in 5 min by four agents' Playwright runs, found only
  by a transcript search.
- **Automated browser sessions' calls are not judged, nor learned.** An
  op's window is judged on its calls minus those of `browser` clients (the
  browser agent mark: an e2e run's browser, the agent browser, a Playwright
  an agent launched — request-origin's `agent-browser:` key;
  `automatedBrowserCalls`, a lower bound, so the rest errs toward firing),
  and only the rest enters its history: an e2e run reloads the app dozens of
  times, crossing every boot read's bar and raising its usual count. Other
  agent-marked clients (a CLI, a proposal send, the harness's Node-side
  fetch) are judged like a user. A report that still trips carries the
  left-out calls as `automatedCalls`; `byClient` lists every client. A loop
  only an automated browser drives (even against main) is not seen here;
  work it sets off outside its client scope (a watcher, a push cascade)
  still counts.
- **A sampled label is not judged.** A latency leaf recorded with `sampled`
  (a throttled probe: the watch delivery-lag probe, one sample per instance
  every 5 s) marks its aggregate `sampled`; its count says how many probes
  ran, not how often anything was called, so op-rate skips it
  (report-1796145600-qxwozm). What it samples is counted on its own label.

### op-rate judges each op against its own history

A call count says nothing on its own: `push conversations.partial-message` at
~760 calls / 5 min is a watched agent streaming its reply (one push per 50 ms
throttle, ~2.5/s), every window it streams; `flush flushNotifies` at ~1,270 is
ordinary load. One static bar per span kind (500 / 1,000 / 5,000) fired on those
every day, and could not see a loop that is small in absolute terms but far above
what its op normally does. So an op's window is judged against **that op's usual
count in that kind of window** (`server/internal/op-rate-baseline.ts`, pure and
unit-tested):

- **Two regimes.** `boot` — a backend's first window (process start → first
  tick), and the next one too when that tick came within `BOOT_SETTLE_MS` (3 min)
  of the start (the reconnect burst lands after the backend is ready, so a
  process started just before a tick has it in its second window): every tab
  replays its subscriptions, catch-up runs. `steady` — every later window. Main restarts dozens of times a day, so one history mixing them
  would make every boot burst the bar steady windows are judged against.
- **History** — per op, regime and UTC day, how many windows landed in each
  call-count bucket (`op_rate_day_buckets`; buckets exact to 16, then a
  quarter-octave apart); per regime and UTC hour, how many windows were judged
  (`op_rate_windows`): a window an op was not called in is the difference; per
  op and UTC day, its calls in each hour (`op_rate_day_hours`). Each backend
  writes its own (per-worktree DB; excluded from fork, backup and the change
  feed; swept after 9 days).
- **One row per op and day, its counters an array** (`windows[bucket]`,
  `calls[hourOfDay]`, each upsert adding element by element). A baseline read
  touches at most ops × days rows. The first layout — a row per (op, day,
  bucket) and per (op, hour) — spread one op's week over ~75–170 rows, each
  inserted at its own moment and so on its own heap page: reading 59 ops visited
  4,270 pages for 4,350 rows (twice the table), ~5 ms cached and 0.7–1.8 s of
  random reads when the host was under memory pressure (slow-op reports of
  2026-11-15). The ops are matched as one `= ANY($1::text[])` parameter, so each
  read is one `db` label whatever the number of ops.
- **Usual** = a high quantile of the op's windows over the **7 days before
  today** (today excluded: a loop that started today is never its own baseline):
  the 99th percentile of steady windows (an op is at most this busy in all but
  ~20 of the week's ~2,000 windows — a recurring burst is usual, a new loop is
  not), the 90th of boot windows. Read as the bucket's upper bound, so it errs
  high (toward not firing).
- **Trips** past `max(minCallsPerWindow, baselineFactor × usual)` (defaults 60
  and 3). Calls are per standard 5-min window: a window the queue stretched is
  scaled down, a short (boot) one is not scaled up.
- **The hour horizon.** A window bar leaves room on a bursty op (main's
  `sub config-v2.values`: median ~100 calls a window, its busiest 1 % ~1,500) for
  a loop that doubles its traffic for hours. Its hours are far smoother, so each
  tick also judges the op's calls in the **clock hour so far** (this window
  included) against the 95th percentile of its past hours (hours with ≥ 10 judged
  windows; ≥ 24 of them needed), past `max(12 × minCallsPerWindow, baselineFactor
  × usual hour)`. The hour so far only grows, so judging it against whole hours
  never fires early; the history is in the DB, so main's restarts (several an
  hour) do not reset it. When both trip, the op's one report is the trip
  furthest past its bar.
- **Warm-up.** Under a day of steady history (288 windows), steady windows are
  judged on the per-kind `…PerWindow` thresholds (the old bars); under 10 past
  boot windows, boot windows are not judged (logged to the `op-rate` channel) —
  what op-rate did before it had a history. A fresh worktree is in warm-up: it
  does not inherit main's history, whose traffic it never carries.
- A report carries `baseline: { over: "boot" | "steady" | "hour", usualCalls }`
  when judged on the history, nothing when judged on the warm-up bar.
- **A boot-window trip on a restart the tabs replayed is evidence, not a
  report** (slow-ops' `fileFinding`): the window (process start → the tick)
  holds the replay every tab waited on, so the trip is listed on the tabs'
  `live-again` reports instead (D26 step 3,
  `research/2026-11-27-debug-per-op-findings-as-evidence.md`). A boot nobody
  replayed files as before. Steady and hour trips — an op called far more than
  usual, wasted work — always file, as op-time does.

### Windowing & counter-reset handling

- The profile counts cumulatively since its **epoch** (`getRuntimeProfile()
  .sinceMs`: process start, or a `resetRuntimeProfile()`). `planTick` reads which
  window a tick closes from the epoch and this process's previous tick: the same
  epoch → a steady window since that tick; the process's first tick → the boot
  window, every count from 0 (a boot burst is judged, never swallowed as a
  seed); a reset since the last tick (boot-bench's synthetic burst) or a first
  tick more than two windows after the start (the queue held the job) → not
  judged, only seeded.
- Within one epoch a count never decreases: a lower one throws.
- **A tick commits only once it succeeded.** The new readings become the state
  the next tick diffs against, and the window joins the history, only after
  every report is filed: a tick that throws and is retried re-diffs the same
  window and records it once.
- **An op's history starts at its first called hour** in the span. A changed
  SQL text is a new `db` label: counting the hours before it existed as "not
  called" made its usual rate that of the hours it had lived through, so a
  label born at noon read its first busy morning as 25× its quiet evening
  (2026-11-17). Until the op has a regime's `MIN_HISTORY_WINDOWS` of its own,
  its steady windows are judged on the warm-up bar (never as a jump from 0) and
  its boot windows not at all, and until it has `MIN_COVERED_HOURS` covered
  hours of its own, its hour is not judged. The span cannot tell a renamed
  label from an op idle for most of the week: one woken within the last day
  is judged as young too (the warm-up bar), erring toward not firing. The hour horizon judges only ops called in this window,
  so an hour trip stops with its op.
- op-time keeps its own seed rule (`windowDelta`): the first observation of a
  label's time seeds its baseline and fires nothing.

### Top-N cap

A pathological burst across many ops is capped at the top **20** per-op trips per
tick (ranked by delta desc) to bound report creation. The cap is **combined** across
op-rate and op-time per-op trips — one ranking, one budget — so a storm on either
axis can never storm report creation. The sort key is each trip's own delta (calls
for op-rate, ms for op-time); the units differ, so the ranking exists only to
decide which trips to drop under the shared cap, not to compare severity across
op types. Over-cap trips are not silently dropped — the dropped count is logged to
the `op-rate` log channel (per repo policy: no silent truncation). Per-kind rollup
reports are separate (≤ one per kind, ≤ 7 total) and not subject to this cap.

## Thresholds & budgets (config_v2, mirroring slowOpConfig)

`enabled = true`, plus, for each span kind, a `…PerWindow` **call-rate** threshold
(op-rate) and a `…MsPerWindow` **aggregate-time** budget (op-time), read live each
tick via `getConfig` and editable in Settings → Config:

- Call-rate: `minCallsPerWindow = 60` and `baselineFactor = 3` (see above). The
  per-kind warm-up bars: `httpPerWindow = 500`, `loaderPerWindow = 500`,
  `subPerWindow = 500`, `pushPerWindow = 500`, `flushPerWindow = 1000`,
  `dbPerWindow = 5000`; `kindThreshold(kind, cfg)` maps each `SpanKind` to its
  field.
- Aggregate-time (ms/window): `httpMsPerWindow = 30000`, `loaderMsPerWindow =
  60000`, `subMsPerWindow = 15000`, `pushMsPerWindow = 30000`, `flushMsPerWindow =
  60000`, `dbMsPerWindow = 60000`, `jobMsPerWindow = 120000`, plus `rollupFactor =
  4`. Defaults sit ~1–2 orders of magnitude above typical healthy 5-min per-op
  deltas (single-digit seconds), so a breach is a genuine cost signal; `sub` is
  tighter (origin work should be cheap), `job` loosest (backfills/syncs run long).
  `kindMsBudget(kind, cfg)` maps each `SpanKind` to its field.

## Why a pull-diff job (not a recorder hook)

The recorder (`runtime-profiler/core/recorder.ts`) is load-bearing, zero-dep, and
isomorphic — it must not gain a back-edge to a monitor. It already accumulates
`count` cumulatively. The job and the recorder live in the **same worktree
process**, so the job imports `getRuntimeProfile()` directly and diffs successive
snapshots in module-level state. The recorder stays pure. (Same separation as
live-state-churn's accumulator + scheduled job.)

## Why per-worktree, singleton, cheap

- **`perWorktree: true`** — the runtime profiler is per-process in-memory state, so
  call counts accumulate per-backend and must be sampled per-backend.
- **`dedup: "singleton"`** — the monitor itself can never pile up.
- **`maxAttempts: 3`** — a transiently-broken monitor doesn't become a dead-job
  storm of its own.
- **One in-memory pull, two small DB round trips** — the window's calls are added
  to the history (one upsert), and only ops past the lowest bar that could fire
  read theirs; reports fire only on a tripped threshold (silent when healthy), and the engine's velocity limiter +
  dedup absorb bursts. The kind sets `notifCooldownMs ≈ 10 min` so a persistent
  hot op re-alerts the bell periodically without spamming — which is also the
  engine's re-alert floor, so this kind simply sits on it (a cooldown is only
  ever a raise; no kind can ask for silence).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Op-rate + op-time report renderers: one-line Debug → Reports summaries for the op-rate (call-count) and op-time (aggregate-time, with View-trace chip) kinds, plus the per-kind threshold/budget config registration. Profiler-diff monitor: a cheap per-worktree scheduled job that diffs the runtime profiler's per-op call counts (op-rate) AND cumulative wall-clock time (op-time count×cost) each tick, files deduped reports per hot/over-budget op plus a per-kind aggregate-time rollup, and captures a coherent-instant trace on each op-time per-op trip — all through the existing reports engine.
- Web:
  - Contributes:
    - `ConfigV2.WebRegister` "op-rate"
    - `Reports.KindView` → `OpRateSummary`
    - `Reports.KindView` → `OpTimeSummary`
  - Uses:
    - `config_v2.ConfigV2`
    - `debug/trace/engine.TraceChip`
    - `primitives/css/badge.Badge`
    - `primitives/css/inline.Inline`
    - `reports.Reports`
- Server:
  - Contributes:
    - `ConfigV2.Register` "op-rate"
    - `report-kind` "op-rate"
    - `report-kind` "op-time"
    - `change-feed-exclusion` "op_rate_day_buckets"
    - `change-feed-exclusion` "op_rate_day_hours"
    - `change-feed-exclusion` "op_rate_windows"
    - `fork-data-exclusion` "op_rate_day_buckets"
    - `fork-data-exclusion` "op_rate_day_hours"
    - `fork-data-exclusion` "op_rate_windows"
    - `backup-data-exclusion` "op_rate_day_buckets"
    - `backup-data-exclusion` "op_rate_day_hours"
    - `backup-data-exclusion` "op_rate_windows"
  - Uses:
    - `config_v2.ConfigV2`
    - `config_v2.getConfig`
    - `database.db`
    - `database.DbExecutor`
    - `database.writeAtomically`
    - `database/admin.ExcludeFromBackup`
    - `database/admin.ExcludeFromFork`
    - `database/sql-column.parsedText`
    - `debug/slow-ops.fileFinding`
    - `debug/trace/engine.captureTrace`
    - `infra/jobs.defineJob`
    - `infra/retention.defineRetention`
    - `network/live/change-feed.ExcludeFromChangeFeed`
    - `primitives/log-channels.Log`
    - `reports.ReportKind`
    - `reports/engine.recordReport`
  - DB schema: `plugins/debug/plugins/op-rate/server/internal/tables.ts`
  - Register:
    - `defineJob('debug.op-rate-monitor')`
    - `defineJob('retention.op_rate_day_buckets')`
    - `defineJob('retention.op_rate_windows')`
    - `defineJob('retention.op_rate_day_hours')`
- Core:
  - Uses:
    - `config_v2.defineConfig`
    - `fields/bool/config.boolField`
    - `fields/int/config.intField`
  - Exports (types):
    - `OpRateClientCalls`
    - `OpRatePayload`
    - `OpRateRegime`
    - `OpRateSpan`
    - `OpTimePayload`
  - Exports (values):
    - `clientInWords`
    - `clientsInWords`
    - `OP_RATE_REGIMES`
    - `OP_RATE_SPANS`
    - `OP_RATE_TOP_CLIENTS`
    - `OP_RATE_TOP_VARIANTS`
    - `OpRateClientCallsSchema`
    - `opRateConfig`
    - `OpRatePayloadSchema`
    - `OpTimePayloadSchema`
- Cross-plugin:
  - Uses tokens: `ui/tokens/color-palette --muted-foreground`

<!-- AUTOGENERATED:END -->

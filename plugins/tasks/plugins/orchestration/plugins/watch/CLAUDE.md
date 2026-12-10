# watch

What happens in a task subtree reaches the **nearest live watcher** above it —
an agent (one `event` turn per batch) or code (a `WatchHandler`). Plan:
`research/2026-10-28-tasks-watcher-report-building-block.md` §1.

## Pieces

- **Watches** — `task_watches`: a watcher (`{ kind: "conversation",
  conversationId }` | `{ kind: "code", handler, key }`) on a task's subtree.
  Live while `ended_at` is null and its conversation (if any) is not `done`.
  `watchTask(taskId, watcher, exec?)` is idempotent per (task, watcher) and
  starts with the subtree's current quiet state; `endWatch`, `retargetWatch`
  (a watcher rolling over — no caller yet), `watchesOf(conversationId)`.
- **Sources** — `watchSource({ id, on, toEvents })` returns `[WatchSource,
  Trigger]`; spread it into `contributions`, so a source is never declared
  unfed. Contributed by the plugin that owns the fact (`tasks` — created /
  started / settled / stopped / held; `outcome-report` — reported / asking; `push-and-exit` —
  flagged). `kind` is an open string. This plugin names no source.
- **Routing** (`watch.ingest`) — each event goes to the nearest live watch up
  the folder chain (the task's own first), never one its actor owns and
  never one an agent of the event's own task owns — the task's manager, by
  the same rule `tasks_ext_manager` is derived by — into `watch_inbox`, and `watch.deliver` is enqueued on the same transaction. No
  live watch: dropped (the digest still shows ancestors what changed). An
  event may name `routeTaskId`: routed up THAT task's chain while still about
  its own `taskId` — how a fact about a task in no tree (a root waiting in
  a queue no tree holds) reaches the tree that should hear it.
  An agent never hears its own task's status: a root's tree watch watches
  the tree below it. Told, an agent whose task status follows its turns (a
  delivered attempt reads `done` while its agent rests) was woken by every
  turn it ended and moved the task back with the next — one turn a second
  for 12+ min (conv-1796866859-wx47uy, 2026-12-10: ~12k job runs per 5 min).
- **Quiet** (`watch.quiet`) — re-evaluated for every live watch on the chain
  on `tasks.statusChanged`, on a conversation being created, entering or
  leaving a busy state or changing while at rest, and after routing. Active =
  an agent busy (`isAgentBusy`: `starting`/`working`) on a subtree task other
  than the watcher's own, an agent that reads idle but a turn is about to
  reach (`automaticTurnComing`: a queued compaction, a turn typed and not
  started — the status lags both; 2026-12-01: two supervisors told "quiet"
  in the instant between a worker queuing a compaction and the `/compact`
  reaching it), or an armed task that can launch (`listLaunchableArmedIn`:
  not blocked, held or dropped). Only a false → true flip of
  `task_watches.quiet` raises one `quiet` event. **A `quiet` event is a claim
  about the present**: every evaluation that finds the subtree busy withdraws
  any undelivered one — flip or not, since the flag can already read busy
  while one waits (2026-11-22: replayed quiet rows passed a re-check that
  withdrew only on a flip) — and delivery re-checks before sending: the
  watcher may be held long after it was recorded, and an agent launched
  meanwhile (still `starting`) must not be reported idle (2026-11-14: three
  supervisors told "quiet" while their child was starting). The agent
  settling raises a fresh one.
- **Delivery** (`watch.deliver`, keyed by watch) — a dead watch re-routes its
  rows to the next live watch above; a conversation watcher that cannot take
  an automatic turn (`conversations/automatic-turn`'s readiness: stopped
  `gone` — re-decided by its resume — busy,
  `waitingFor` set — an event turn would answer its question — or another
  plugin's `PendingTurn`, such as a compaction, goes first) is held. Its own
  `conversation.statusChanged` re-enqueues delivery — which fires on leaving
  a busy status AND on `waitingFor` clearing with the status unchanged (a
  question answered); a pending turn ends by making the agent busy, then
  idle. Otherwise every undelivered row goes into
  ONE turn whose id is derived from the row ids (`turnIdFor`); the turn is the
  event lines plus the tree digest, submitted as kind `event`. A code watcher
  gets the batch on the delivering transaction, its rows marked delivered on
  it; a throw rolls both back. A conversation turn is sent in a SECOND step,
  after the read commits (`claimDelivery` → `sendClaimedTurn`): submitting a
  turn opens transactions of its own and may resume the agent, so holding a
  claim across it pinned a background transaction lease while waiting for
  another — three deliveries at once took all three and wedged the backend
  (2026-10-30).
- **Delivered is written once, with the turn** — `delivered_in_turn` is set
  only by `markDelivered`, on the transaction that records the turn in the
  ledger (`submitTurn`'s `onRecorded`), and nothing ever clears it. So a send
  that records no turn (it threw, the conversation stopped, the backend died)
  leaves its rows undelivered for the next run, and a recorded turn is never
  sent again. Delivery never asks the ledger whether a turn exists: its
  settled rows are swept after 7 days, and reading "no row" as "never sent"
  re-sent week-old events as new (2026-11-21/22, five watchers). Rows that
  changed while the turn was sent (a `quiet` withdrawn, another delivery
  first) roll the record back (`BatchChangedError` → `changed`) and the job
  runs again over what is left.
- **A watcher that stops mid-send is an outcome, not a failure** — the claim
  reads the watcher live, then it closes before the turn is submitted
  (2026-11-26, report-1795719040-48osuf): the ledger refuses an `event` into a
  stopped conversation (`stopped`, nothing recorded), `sendClaimedTurn`
  answers `stopped` and the job runs delivery again, which decides from the
  new status — a `done` watcher's watch is dead, so its rows re-route; a
  `gone` one is held (readiness `stopped`) until its resume's status change.
  It used to throw, and the job's retries failed the same way.
- **Stop waiver** — a conversation owning a live, not-quiet watch may stop: the
  next event wakes it.
- **Capability** — `watch.children: true` (core). `add_task` makes the caller
  watch each task it files when granted.
- **Tree watch** — `watch.tree` (core): the conversation running the root task
  of a mandate granting it takes the root's agent watch over
  (`takeOverTreeWatch`, idempotent), so it watches — and manages — the whole
  tree. Decided by one rule (`takeOverIfTreeRoot`, `machine/internal/jobs.ts`)
  at two moments: an agent starting there (`watch.on-conversation-created`),
  and a running task's mandate changing under its agent
  (`watch.on-mandate-changed`, on `tasks.mandateChanged`: `become_supervisor`,
  the task detail's Mandate select). Without the second, an agent that filed
  tasks as interactive and then became a supervisor watched none of them
  (2026-12-03: its child was not nested under it in the Queue, and its
  events were dropped).

- **Managed by** — `tasks_ext_manager` (`taskManagerShape`, core): a task is
  managed by the task of the nearest live agent watch up its folder chain (the
  task itself first; the oldest on one task) whose watcher is not the task's
  own agent — the same rule events route by. So a supervisor root owns its
  whole tree, and when a sub-supervisor's conversation ends, the tasks it
  managed go up one level. A root's own tree watch does not manage the root;
  code watches manage nothing. Derived only by `refreshTaskManagers` (over
  each given task's subtree) — on every watch write, on the watcher's
  conversation ending or coming back, on `tasks.created` / `tasks.refiled`
  (`watch.on-task-filed`), and by `watch.managers-reconcile` (startup warm-up
  + nightly; a cascade-deleted watch runs no app code). Exposed as `managedBy` (Agent / You) in every list
  whose rows reach a task: a Queue view filtered `Managed by is You` shows
  only what no agent is looking after. `managerTaskId` itself is exposed too
  (hidden by default): the Queue draws a managed task beneath its manager's
  row with it (DataView `attach`, `queue-attach.ts`).

Every delivering job is main-only (`isMain()`): a forked worktree DB inherits the trigger
rows and the watches. The manager refreshes run everywhere — they rewrite a
derived row from the DB's own watches and deliver nothing. Delivery logic takes ports (`claimDelivery` / `sendClaimedTurn`), so tests drive
it over the real tables with a fake agent.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Watch, web half: registers the watch and watch-event id kinds, so their ids are recognised in the browser as on the server; presents the exposed `managedBy` field (Agent / You — whether another task's agent watches the task) and `managerTaskId` (the watching agent's task, hidden by default) in every list whose rows reach a task; registers the Watch instructions config (Settings → Config). Watch, every host's half: task_watches (who watches which task's subtree; live while not ended and its conversation not done) and watch_inbox (routed, not yet delivered events), with their id kinds; watchTask / endWatch / retargetWatch / watchesOf; the WatchSource and WatchHandler contribution kinds; tasks_ext_manager (which task's agent watches each task, exposed as the `managedBy` field — Agent / You — of every list whose rows reach a task); the routing, quiet and delivery policy over the tables; and the stop waiver (a watcher whose subtree still has work running may stop — the next event wakes it); and the Watch instructions config (the Mandate lines a watcher is told, as editable prompts). Names no source, handler or workflow.
- Web:
  - Contributes:
    - `ConfigV2.WebRegister` "agent-instructions"
    - `IdKinds.Kind` "watch"
    - `IdKinds.Kind` "wevt"
    - `FieldPresentation.Register` "exposure:tasks_ext_manager"
  - Uses:
    - `config_v2.ConfigV2`
    - `ids.IdKinds`
    - `network/live.FieldPresentation`
- Server:
  - Contributes:
    - `ConfigV2.Register` "agent-instructions"
    - `ids.kind` "watch"
    - `ids.kind` "wevt"
    - `conversations.stop-waiver` "watch"
    - `live.columns.expose` "tasks ← tasks_ext_manager"
    - `fork-data-exclusion` "watch_inbox"
    - `mandateCapability` "watch.children"
    - `mandateCapability` "watch.tree"
    - `trigger` "watch.on-conversation-created"
    - `trigger` "watch.on-conversation-status"
    - `trigger` "watch.on-mandate-changed"
    - `trigger` "watch.on-task-filed"
    - `trigger` "watch.on-task-filed"
    - `trigger` "watch.on-task-status"
  - Uses:
    - `config_v2.ConfigV2`
    - `conversations/stop-gate.StopWaiver`
    - `database.db`
    - `database.DbExecutor`
    - `database/sql-column.parsedJson`
    - `ids.idColumn`
    - `ids.IdKinds`
    - `ids.idRef`
    - `infra/entity-extensions.defineExtension`
    - `network/live.LiveColumns`
    - `tasks/auto-start.listLaunchableArmedIn`
    - `tasks/tasks-core._attempts`
    - `tasks/tasks-core._conversations`
    - `tasks/tasks-core._tasks`
  - DB schema: `plugins/tasks/plugins/orchestration/plugins/watch/server/internal/tables.ts`
  - Entity extension of: `tasks/tasks-core` (table `tasks_ext_manager`)
  - Exports (types):
    - `WatchHandlerCtx`
    - `WatchHandlerEntry`
    - `WatchRow`
  - Exports (values):
    - `endWatch`
    - `retargetWatch`
    - `takeOverTreeWatch`
    - `watchesOf`
    - `WatchHandler`
    - `watchTask`
- Core:
  - Uses:
    - `config_v2.defineConfig`
    - `config_v2/prompts.promptField`
    - `fields/text/config.textField`
    - `ids.defineIdKind`
    - `ids.IdOf`
    - `infra/entity-extensions.defineExtensionShape`
    - `tasks/tasks-core.tasksEntityRef`
  - Exports (types):
    - `Watcher`
    - `WatchEvent`
    - `WatchEventInput`
    - `WatchId`
  - Exports (values):
    - `QUIET_EVENT_KIND`
    - `taskManagerShape`
    - `WatcherSchema`
    - `watchEventIdKind`
    - `watchIdKind`
    - `watchPromptsConfig`
- Cross-plugin:
  - Imported by:
    - `conversations/conversation-view/push-and-exit`
    - `conversations/conversations-view/data-view/queue`
    - `tasks`
    - `tasks/automations`
    - `tasks/background-supervisors`
    - `tasks/background-supervisors/sessions`
    - `tasks/outcome-report`
- Machine:
  - Exports (values): `watchSource`
  - Register:
    - `defineJob('watch.ingest')`
    - `defineJob('watch.quiet')`
    - `defineJob('watch.deliver')`
    - `defineJob('watch.on-task-status')`
    - `defineJob('watch.on-task-filed')`
    - `defineJob('watch.on-conversation-status')`
    - `defineJob('watch.on-conversation-created')`
    - `defineJob('watch.on-mandate-changed')`
    - `defineJob('watch.managers-reconcile')`
    - `defineWarmup('watch.managers-reconcile')`
- Sub-plugins:
  - **`capabilities`** — The watch.children and watch.tree mandate capabilities as plain data. A leaf, so a mandate author (mandate-presets, reached from conversations) can grant them without a cycle through watch, which…

<!-- AUTOGENERATED:END -->

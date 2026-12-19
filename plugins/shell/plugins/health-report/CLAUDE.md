# health-report

One dot that answers "is everything fine?", merged from health rows any plugin
registers, opening a short human-readable report. Fine-grained debugging stays
in Debug → Reports / Timeline; this is the high-level summary. Design:
[`research/2026-09-10-global-unified-health-report.md`](../../../../research/2026-09-10-global-unified-health-report.md).

This plugin owns the `HealthReport.Row` slot and renders it. It knows no
contributor: every row, including the worktree identity and the connection, is
a contribution from the plugin that owns that fact.

## Contributing a row

**A new row is placed in the `more` overflow** of
[`config/shell/health-report/row.jsonc`](../../../../config/shell/health-report/row.jsonc)
when the build asks you to place it, never in the visible list. It still shows
on its own whenever it needs a look or is worth knowing (attention, critical,
info). A row goes in the visible list only when the user asks for it.

Three kinds, and the kind is the whole contract:

```ts
import { HealthReport } from "@plugins/shell/plugins/health-report/web";

// A status row: has a state, feeds the dot.
HealthReport.Row({
  kind: "status",
  id: "connection",
  title: "Connection",
  useStatus: useConnectionHealth, // () => HealthStatus
  actions: OpenDebugHealth,       // optional trailing controls
  glance: QueueBars,              // optional, under the summary
  component: QueueDetail,         // optional expandable detail
});

// An info row: says where you are, never how healthy it is.
HealthReport.Row({
  kind: "info",
  id: "worktree",
  icon: MdAccountTree,
  useInfo: useWorktreeIdentity,   // () => { title, summary }
  actions: WorktreeActions,
});

// A row set: one contribution, one status row per item of a live list.
HealthReport.Row({
  kind: "set",
  id: "sites",
  title: "Sites",                 // its one row while pending / failed
  useRows: useSiteRows,           // () => SetRows
  glance: SitePulse,              // optional, ({ rowKey, expanded })
  component: SiteDetail,          // optional, ({ rowKey })
  actions: SiteActions,           // optional, ({ rowKey })
  remedy: DeploySite,             // optional, ({ rowKey })
});
```

- **`useStatus` runs all the time**, report open or not — it is what colours the
  dot. Keep it a cheap read of state that is already resident. It returns
  `{ state: "ok" | "info" | "attention" | "critical", summary, transitioning? }`,
  `{ state: "unknown", summary? }`, `{ state: "not-applicable", summary }` or
  `{ state: "absent" }`.
- **`info` is "fine, and worth knowing"** (a quiet grey — `status-dot`'s
  `neutral` tone: not a problem and not something running, so it wears no
  status colour; blue means running): a new version waiting, a
  deploy under way. Not a problem — it is not counted, offers no `remedy`, and
  joins the list from behind the chevron like any row that stands out. With `transitioning` it is
  work in progress: it pulses in the `live` tone (blue — running now). Use it instead of `ok` whenever green would hide something
  the user would want to see, and instead of `attention` whenever nothing
  needs them. An `info` may also carry `marks` (`HealthMark[]`): small icons
  the dot shows INSTEAD of greying while the row is `info` (a privileged
  window open), for what the user should see at a glance without opening the
  report — like an ambient attention, the dot folds it as `ok`.
- **An `attention` can be acknowledged** when the row gives it a key:
  `{ state: "attention", summary, acknowledge: "<what this condition is>" }`.
  The row draws Acknowledge; once the user clicks it, the report publishes
  the row as `info` (grey and still listed; the dot and the verdict fold it
  as `ok` — `isAcknowledged` — so the dot is green again)
  with Undo — until the row returns a different key, which raises amber
  again. Build the key from what makes the condition new (the items at
  their level, the period), never from what wobbles inside it (a count, a
  pace). Leave it unset for a breakage the user must fix. `critical` cannot
  carry one. Stored per row id in `health_acknowledgement` (the
  `health-report.acknowledgements` live collection); `acknowledged` on
  `info` is the report's, never a row's.
- **`unknown` is a state, not a stand-in.** Without a summary it means "not
  known yet": grey and pulsing, and the report says "Checking…". With one it
  means "known to be unreadable right now" ("Unknown while disconnected"): grey
  and still. Never return `ok` because you do not know yet.
- **`not-applicable` is "this check does not exist here"**, not "can't read
  it": a machine-only check under a host without the computer (its read is
  `unavailable` — return `{ state: "not-applicable", summary: result.message }`).
  The merge leaves it out, so it neither greys nor greens the dot; the row is
  listed with a hollow dot and its summary saying why.
- **`absent` is "this row has nothing to say here"**: `{ state: "absent" }` —
  the row is not drawn at all and the merge skips it (the updates row on the
  repo that has nothing to update from). Use `not-applicable` when the user
  should see that the check exists but does not apply.
- **A row whose state is its name** returns a `title` with its known state
  (`{ state: "info", title: "equin is out of date", summary: "…" }`); the
  row is drawn under that title instead of its own, and the verdict uses it.
- **Info rows cannot move the dot.** They have no field to declare a state
  through, so this holds by construction. Their `useInfo` runs only while the
  report is open.
- **The chevron exists iff a `component` does** (detail-sections' rule). The
  detail is mounted only while expanded. `glance` sits inside the row's click
  target when the row is expandable, so it must be presentational — controls go
  in `actions`. It gets `expanded` (`GlanceProps`), so it can show less while
  the row is collapsed.
- **`remedy` is the control that fixes the problem** ("Update"): drawn after
  `actions` only while the row is `attention` or `critical`.
- **A row set is N status rows from one contribution** (one per deployed
  site). `useRows` returns `{ kind: "pending" }`, `{ kind: "error", summary }`
  or `{ kind: "ready", rows: { key, title, status }[] }` (`SetRows`); it runs
  all the time, like `useStatus`, and once for the whole set — read ONE value
  that already holds every item's state. Each item is then an ordinary status
  row: merged and counted on its own, drawn where the set sits in the slot
  order, tucked or surfaced like any row, with its own expand state. Its `title` is
  the item's (a known state's `title` still overrides it). The parts are the
  set's, told which item they draw (`rowKey`, `SetItemProps`) — one component
  instance per item, so per-item reads (a live value keyed by the item) go
  there, mounted only while the report is open. While `pending` the set is
  one grey "Checking…" row under its `title`; on `error` one grey row with the
  summary; `ready` with no items draws nothing and does not move the dot. Two
  items sharing a key crash the set's check.
- **A state may name its own glyph**: `icon` on an `info` or `attention`
  status is drawn in the dot's place on the row's line, in the level's tone —
  for a state that is a kind of thing rather than a reading (a window held
  open: a shield; a request waiting: a fingerprint). The merged dot stays a dot.
- **A set's waiting requests are drawn first** (`SetRow.requests`): a set
  that declares `requests: { title, actions? }` says its items in `attention`
  wait for the user's answer (a Touch ID). The report takes them out of their
  place and draws them above every other row, together in one
  attention-washed card (`HealthRequestsView`) — headed by `title(count)` and
  the set's `actions` over all of them ("Deny all") once more than one waits.
  The per-item answer (Approve / Deny) is the set's ordinary `actions`. The
  set's other items stay where the set sits. This is the one exception to
  "never by status": what blocks an agent on the user is read first.
- **Show your row on its own with `HealthLineView`** (web barrel): one line
  drawn from its parts (`status`, `title`, `glance`, `actions`, `detail`,
  `defaultOpen`) — the very component the report draws each status line and
  set item through, so an exhibit of a contributor's row
  (`box-link/site-row`'s `site-row/<state>`) is the row, pixel for pixel.
- **Point at your own pane from `actions`.** The report has no footer and never
  names a contributor's pane.

## Causes: a failure that is not the row's own

A failure says WHY it happened. `attention` and `critical` REQUIRE
`causedBy`: tsc refuses an amber or red status that does not choose. A
failure that talks to an outside host returns `unreachableStatus(failure,
words)` (`infra/health/internet` core — the cause and its time come from the
classified `UnreachableFailure`, so it folds grey while the machine is
offline); anything else writes `ownFailure`:

```ts
import { ownFailure } from "@plugins/shell/plugins/health-report/core";

{ state: "critical", summary: "Resend refused the key", causedBy: ownFailure }
{ state: "critical", summary: "Unreachable since 14:02",
  causedBy: { cause: "internet", at: failure.at } } // the failure's own time
```

`ownFailure` (`{ cause: null }`) is a local breakage, a refusal, a bug: it
always counts. `{ cause, at }` names a cause contributed beside the rows, by
the plugin that owns that fact — the report names none:

```ts
HealthReport.Cause({
  id: "internet",
  label: "Offline",               // drawn "Offline since 14:02"
  icon: symbol("wifi-off"),       // its mark on the dot
  useOutages: useInternetOutages, // () => HealthOutages
});
```

`useOutages` runs all the time (one probe per cause, like `useStatus`) and
returns `{ state: "pending" }` or `{ state: "ready", outages: { from, to? }[] }`
(`to` unset = ongoing). Read `at` off the failure itself, never the render
time: an outage TIMELINE, not an "offline now" flag, is what keeps a row that
has not retried since the reconnect grey instead of flashing red, and keeps a
failure outside any outage (your own box down while online) red.
A cause opens an outage at its FIRST failed observation (the failure that
made it look), never the later moment it confirmed it: a failure lands before
the detector notices, and an outage that starts after it explains nothing.
Two causes sharing an id throw.

The fold (`explanationOf`, inside `mergeHealth` / `mergeDot`, pure, tested):

- `causedBy.at` inside an outage of its cause → **explained**: like an
  acknowledged attention it is not counted and does not colour the dot; the
  report lists it grey (`explainedView`) under its cause's line, first in the
  report, out of its own place;
- the cause's outages still `pending` → the failure is not known yet (grey,
  pulsing), never a red that turns grey a moment later;
- own failure, outside every outage, or a cause nobody declares (a typo, a
  plugin not loaded) → counted as it is (the loud side). A cause whose hook
  throws explains nothing.

A cause is **active** (`HealthMerge.causes`) while an outage of it lasts or it
explains a failure: the dot shows its mark (after the ambient marks), the
report draws its line ("Offline since 14:02", or "Offline 14:02–14:10" once
over), and with nothing else wrong the verdict is its words ("Offline", or
"Offline earlier · 2 checks not rechecked yet" — another row worth knowing or
needing a look speaks first). An explained ambient attention is listed under
its cause too. Exhibit: `health-report/cause`.

## Merge

`mergeHealth` (`core/merge.ts`, pure, bun-tested): precedence
`critical > attention > unknown > info > ok`, so the dot cannot claim a known
state before every status row has reported, and something worth knowing turns
it off green (a quiet grey) rather than hiding in green. `count` is the rows in attention or
critical (never `info`).
`not-applicable` rows are skipped, exactly as if unregistered.
The dot pulses while any row is not known yet or is `transitioning`.

**Zero rows is `ok`** ("All systems normal"): with nothing registered there is
nothing that could be wrong and nothing pending. The report then shows only its
header.

Both merges take the causes' timelines and fold explained failures out (see
Causes above).

The verdict (`verdictOf`) is the header text, the button's tooltip and its
accessible name: "All systems normal", "Checking…", the one non-green row's own
words (its state's `title`, else its summary), "N things to know" (several
`info` rows), or "N things need attention". When every unknown row has said why it
is unknown, the verdict gives that reason instead of "Checking…".

The dot — in the action bar and in the report's header alike — is `mergeDot`:
an ambient attention row (`ambient`: the machine watcher's duress from memory
alone, the watcher already holding builds back) folds as `ok` and adds its
marks (a small icon beside the dot), so routine machine load never turns
either dot orange. The row itself still draws attention, and the verdict still
names it. This is not `info`: ambient is an attention the dot deliberately
does not show; `info` is no problem at all, shown grey.

**The report is a plain list, the rest behind a "v"** (`placeRows`, pure,
bun-tested). The rows are drawn in the slot's layout order, never by status, so
a row keeps its place when it turns red (the dot and verdict already say what is
wrong). The rows the layout puts in an `overflow` entry are the slot's
overflow: they sit behind a chevron at the end of the report ("v", up while
open). A tucked row that **stands out** (`standsOut`: attention, critical,
info, or unknown with a reason — whatever moves the dot off green) is never
behind the chevron: it joins the list after the placed rows until it is fine
again. A row not known yet stays tucked; the header already says "Checking…".
The rule reads only the row's state and placement, never its id.

Row order and placement: the slot's reorder layout
(`config/shell/health-report/row.jsonc` — where a new row is placed, with the
reason beside it, and which rows go in the `more` overflow), read as a tree
with `useSlotLayout` (slot-render): the members of a node whose type declares
`overflow: true` are the rows behind the chevron; any other node (a divider, a
header group) is drawn in its place through its own `render`, its member rows
inside it — never dropped.
`HealthReport.Row` is a render slot the report never `.Render`s: it draws the
rows itself. A row carries no order number — `defineSlot` would reject one.

The layout is a read (`useSlotLayout` returns a `ResourceResult`): until
it is known the open report's body is a loading state — no rows, never the rows
in raw registration order. The header's verdict is drawn over every status the
probes have published (the same set the dot merges). A failed
refresh keeps the last-known order; a first read that fails shows the error
with Retry. The dot is not gated: the probes are mounted per contribution and
the merge reads no order.

## Host mechanics

`HealthReportButton` owns a scoped store (`statuses`: `Record<id, HealthStatus>`;
`sets`: each ready row set's items, in order) and mounts one headless probe per
status row and row set. Each probe calls its row's hook unconditionally (one
component per contribution, so every hook call is rules-of-hooks clean) and
publishes into the store; unmounting removes the entry. The probes run
under an off-screen `OnScreenScope` (live-state), so a check still loading
holds no page load: the dot draws its own "Checking…", and the page a person
opened is ready without it. A probe of your own mounted elsewhere (the Email
row's `EmailHopProbes`) does the same. A set's probe publishes
with `withStatusesUnder`, which replaces everything under the set's id — its
own entry and every `${id}/${key}` — in one write, so a vanished item is
dropped with it; `reportedStatusesOf` is the one read of what a row feeds the
merge (the dot, the header). The dot reads the merge through a selector, so it re-renders only when
what it shows changes.

A probe whose hook throws is caught by its own boundary, which publishes
`{ state: "unknown", summary: "This check crashed" }` (a set: one such row
under its id, its items dropped) — a crashing check greys
the dot, never greens it — and files the crash through the error-boundary
plugin's `boundaryReportSink`, like every other boundary. Each panel row is
drawn through `renderAsContribution` (slot-render's item middlewares and box:
the error boundary, and the element picker's lineage, so a pick on a row names
its contributor); each row's `glance` / `actions` sit in their own
`PluginErrorBoundary`s; the `component` detail is rendered through
`renderIsolated`.

**The button is the action bar's leading mark.** This plugin contributes
`HealthReportButton` to `ActionBar.Lead` (a companion, so it ships wherever the
bar does); `global-action-bar` renders that slot first in both of its hosts —
the docked strip and the floating bar, where collapsed it IS the bar, with the
bar's activities folded onto it — without naming this plugin. The two hosts
are mutually exclusive (the pin), so exactly one button, and one live set of
probes, is mounted per page.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Unified health report: one dot merging every HealthReport.Row contribution (critical > attention > unknown > info > ok — info is a quiet grey (the neutral status tone): worth knowing and not a problem, so it is not counted — blue (live) only while transitioning, work in progress; each level's dot is painted by its status tone — with a count of rows needing a look), opening a popover that lists the rows in the slot's reorder layout order, the layout's overflow rows behind a chevron at the end unless one needs a look. An attention a row gives an `acknowledge` key draws Acknowledge: acknowledged, its row is shown as a grey info with Undo, while the dot and the verdict read it as ok, until its key changes. A failure whose causedBy names a HealthReport.Cause and lies inside one of that cause's outages is explained: not counted, no colour, listed grey under a '<label> since <time>' line first in the report, the cause's mark on the dot while its outage lasts or it explains a failure. Owns the slot, and contributes its button as the action bar's leading mark (ActionBar.Lead); knows no contributor. Owns the health_acknowledgement table — one row per acknowledged health row (the condition key acknowledged, when) — served as the health-report.acknowledgements live collection (boot-preloaded), with the acknowledge upsert and the un-acknowledge delete.
- Web:
  - Slots:
    - `HealthReport.Row`
    - `HealthReport.Cause`
  - Slot contributors: 27 contributors — full list in [REFERENCE.md](./REFERENCE.md)
    - `HealthReport.Row` ×26
    - `HealthReport.Cause` ← `infra.health.internet`
  - Contributes: `ActionBar.Lead` → `HealthReportButton`
  - Uses: 44 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `primitives/slot-render` ×7
    - `primitives/collapsible` ×4
    - `network/live/live-state` ×3
    - `primitives/css/activity-ring` ×3
    - `primitives/css/ui-kit` ×3
    - `primitives/css/status-dot` ×2
    - `primitives/error-boundary` ×2
    - `fields/date/format.useDateFormatter`
    - `infra/endpoints.useFetchEndpoint`
    - `network/live.useLive`
    - `primitives/action-presentation.PanelActionRow`
    - `primitives/css/center.Center`
    - `primitives/css/fill.Fill`
    - `primitives/css/halo.Halo`
    - `primitives/css/line.Line`
    - `primitives/css/rigid.rigidClass`
    - `primitives/css/row.Row`
    - `primitives/css/spacing.Stack`
    - `primitives/css/surface-parts.Part`
    - `primitives/css/text.Text`
    - `primitives/loading.Loading`
    - `primitives/overlay/popover.InlinePopover`
    - `primitives/relative-time.formatRelativeTime`
    - `primitives/row-actions.RowActions`
    - `primitives/scope/scoped-store.defineScopedStore`
    - `shell/action-bar.ActionBar`
    - `ui/icons.Icon`
  - Exports (types):
    - `CausedBy`
    - `CauseFailure`
    - `HealthCause`
    - `HealthInfo`
    - `HealthMark`
    - `HealthOutage`
    - `HealthOutages`
    - `HealthReportRow`
    - `HealthState`
    - `HealthStatus`
    - `InfoRow`
    - `OwnFailure`
    - `SetItem`
    - `SetItemProps`
    - `SetRequests`
    - `SetRow`
    - `SetRows`
    - `StatusRow`
  - Exports (values):
    - `behindMainSummary`
    - `HealthLineView`
    - `HealthReport`
    - `HealthRequestsView`
    - `HealthStepButton`
    - `ownFailure`
- Server:
  - Contributes:
    - `resource.declare` "health-report.acknowledgements"
    - `resource.declare` "health-report.acknowledgements:groups"
    - `resource.declare` "health-report.acknowledgements:rows"
  - Uses:
    - `database.db`
    - `infra/endpoints.implement`
    - `infra/entities.defaultNow`
    - `infra/entities.defineEntity`
    - `network/live.serveCollection`
  - DB schema: `plugins/shell/plugins/health-report/server/internal/tables.ts`
  - Resources:
    - `health-report.acknowledgements` (keyed, window)
    - `health-report.acknowledgements:groups` (push)
    - `health-report.acknowledgements:rows` (keyed, point)
  - Routes:
    - `POST /api/health-report/acknowledge`
    - `POST /api/health-report/unacknowledge`
- Core:
  - Uses:
    - `fields.FieldsRecord`
    - `fields.fieldsToZodObject`
    - `fields/date/config.dateField`
    - `fields/text/config.textField`
    - `infra/endpoints.defineEndpoint`
    - `infra/entities.entityRef`
    - `network/live.liveCollection`
  - Exports (types):
    - `ActiveCause`
    - `CausedBy`
    - `CauseFailure`
    - `CauseTimeline`
    - `DotMerge`
    - `Explanation`
    - `GlanceProps`
    - `HealthAcknowledgement`
    - `HealthCause`
    - `HealthInfo`
    - `HealthLevel`
    - `HealthMark`
    - `HealthMerge`
    - `HealthOutage`
    - `HealthOutages`
    - `HealthReportRow`
    - `HealthState`
    - `HealthStatus`
    - `InfoRow`
    - `OwnFailure`
    - `ReportedStatus`
    - `RowLevel`
    - `SetItem`
    - `SetItemProps`
    - `SetRequests`
    - `SetRow`
    - `SetRows`
    - `StatusRow`
  - Exports (values):
    - `AcknowledgeBodySchema`
    - `acknowledgeHealthEndpoint`
    - `effectiveStatus`
    - `explainedView`
    - `explanationOf`
    - `healthAcknowledgementEntityRef`
    - `healthAcknowledgements`
    - `HealthAcknowledgementSchema`
    - `isAcknowledged`
    - `isPending`
    - `isPulsing`
    - `isTransitioning`
    - `levelOf`
    - `mergeDot`
    - `mergeHealth`
    - `ongoingOutage`
    - `outageContains`
    - `ownFailure`
    - `placeRows`
    - `standsOut`
    - `UnacknowledgeBodySchema`
    - `unacknowledgeHealthEndpoint`
    - `verdictOf`
    - `viewOf`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/color-palette --destructive`
    - `ui/tokens/color-palette --info`
    - `ui/tokens/color-palette --muted`
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/color-palette --success`
    - `ui/tokens/color-palette --warning`
    - `ui/tokens/density --pad-row-x`
    - `ui/tokens/density --pad-row-y`
    - `ui/tokens/density --space-sm`
    - `ui/tokens/shape --radius`
    - `ui/tokens/shape --spacing`
    - `ui/tokens/type-scale --font-weight-semibold`
  - Imported by: 31 plugins — full list in [REFERENCE.md](./REFERENCE.md)
    - `infra` ×9
    - `apps` ×6
    - `debug` ×3
    - `auth` ×2
    - `database` ×2
    - `backup`
    - `build`
    - `conversations/runtime-sdk`
    - `integrations/github-events`
    - `media/image-gen/images`
    - `primitives/dom/web-storage/health`
    - `reports/resource-errors`
    - `tasks/worktree-identity`
    - `upstream`
- Exemptions:
  - Exempts itself from: `react-compiler:no-silent-skips` — `web/components/health-row.tsx`, `web/components/status-probes.tsx` (debt)

<!-- AUTOGENERATED:END -->

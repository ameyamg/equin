# box-link/site-row

The health report's **deployed-site rows** — one per deployment — the UI phase
of [`research/2026-11-19-global-box-link-permanent-site-connection.md`](../../../../../../../../research/2026-11-19-global-box-link-permanent-site-connection.md),
drawn after the prototype `proto-1792516777-e95kao` (_Deployed site_).

## The row set

`HealthReport.Row({ kind: "set", id: "sites" })`. `useSiteRows` reads ONE
value, `deploy.site-health` (`link/core`), and maps each entry to an item:
key = deployment id, title = hostname ?? composition, status = `siteStatus`
(`web/internal/status.ts`, pure, bun-tested). The line never repeats what
the dot says ("Live") nor names the commit (the deploy history does): the
fine states use the health report's `behindMainSummary`, the releases row's
wording too, and the row's step (Deploy / Restart site) is a
`HealthStepButton`, the releases row's Release too:

| Site                         | Status                     | Summary                                                           |
| ---------------------------- | -------------------------- | ----------------------------------------------------------------- |
| live, up to date             | `ok`                       | Up to date · deployed 11h ago                                     |
| behind main                  | `ok`                       | 142 commits behind main · deployed 11h ago                        |
| deploying (any link state)   | `info`, transitioning      | Deploying · since 7:01 PM                                         |
| reconnecting                 | `attention`, transitioning | Reconnecting…                                                     |
| public site failing, box up  | `attention`, transitioning | Public site not answering…                                        |
| public site down, box up     | `critical`                 | Public site down since …                                          |
| deploy failed                | `attention`                | Deploy failed (its ssh never reached the box: caused by the internet, folded while offline) |
| outdated                     | `attention`                | Too old for the live link                                         |
| down / unreachable / refused | `critical`                 | Not answering since … / Unreachable since … / Can't connect · why |
| connecting                   | `unknown` (pending)        | Checking…                                                         |

A run in flight (`siteRunInFlight`) wins over the link's state: while a
deploy or restart runs, the box not answering is most likely that run (a
restart, a deploy installing the link key), and the row reads as it in
progress — blue, never an error — its progress drawn as a glance from the
same answer, so the dot and the progress cannot disagree. Otherwise the
link's state wins over the last run (a box that does not answer is not
"behind" or "failed"). A real box seen from a **worktree** is `main-only` (only main
holds real links): no link state, so the line is worded from the runs and
the running commit alone, nothing is dimmed, and the box's
meters (Server) and Retry are absent. A host without the computer
(`unavailable`) has no sites: the set is `ready` with none.

Deviation from the design table, for the prototype's sake: the title stays
the hostname in every state (the design's "N commits behind main" is the
summary). Behind main and deploying are the report's `info` level — the
prototype's blue dot (pulsing while deploying): worth knowing, not a problem.

## The public path

The link sees the box over SSH only; visitors come through Cloudflare →
Caddy → the app. `site.publicPath` is that path as main's once-a-minute
probe saw it ([`link`](../link/CLAUDE.md) § _The public-path probe_). Only
while the link is live (otherwise the link's own state is the story), once a
miss has counted, and below a deploy in progress, a failing public path is
`attention` until
`PUBLIC_PATH_DOWN_MISSES` (3) counted misses, `critical` from there, and the
alert says where it broke: Cloudflare can't reach the server (520–527 —
Caddy, its firewall), Caddy answers but equin behind it does not (502–504),
another answer, or no answer at all.

**Known limit:** the probe runs on this computer — it watches only while
the computer is awake and main runs. A site seen from a worktree, a demo's
stand-in and a site without a hostname are `unwatched`.

## The parts — three render slots, contributed by their owners

The row knows none of its contributors (collection-consumer separation). Each
part is `{ id, component, exhibit? }` with props `{ deploymentId, site }`
(`site` the item's `SiteHealth`, so a part needs no second read of it), its
order the slot's reorder config (`config/apps/deploy/box-link/site-row/`):

- **`SiteLive.Glance`** — lines under the row's summary, the row collapsed or
  not: a deploy in progress (its legs over a bar,
  `remote-deploy/site-live`), then "7 visitors now" (`analytics/dashboard`).
- **`SiteLive.Step`** — the end of the title line, drawn as the set's
  `actions`: the site's next step, Deploy / Restart site
  (`remote-deploy/site-live`). The same shape as the releases row's Release
  button (`upstream`): one line with the minimal state and the step, more on
  expand.
- **`SiteLive.Section`** — the body's blocks, under the alert (`siteAlert`:
  the link's loss or the failed run's own message, in one sentence):
  Visitors (`analytics/dashboard`, with `SiteVisitors.Note` notes — "2 new
  messages" from `site-messages/inbox`), Server (this plugin). A refusal the
  running deploy fixes says nothing here while it runs.
- **`SiteLive.Action`** — the footer: Investigate (`deploy-history/investigate-failure`), Retry now (this
  plugin), Open run (`deploy-history`), Open site (this plugin). Each decides
  for itself whether it applies to the site now (`null` otherwise); the
  footer hides while none drew a control.

`SiteLiveBlock` / `SiteLiveAside` (web barrel) are the block frame every
section draws through (small-caps name, a figure at the line's end, content
under), and `siteFreshness(site)` is the one answer to "dim the box's
numbers?" (`live` / `stale` with when it was last heard / `elsewhere`).

**Server** reads `deploy.box-links` itself (pushed on every beat, which
`deploy.site-health` is not): CPU / memory / disk meters (`Meter`, success
green, amber past 60 %), "Up 6 d" — or, once the link is not live, "Last
heard 4m ago" with every meter dimmed. **Retry now** (`POST
/api/box-link/:deploymentId/retry`) while the link is reconnecting, down,
unreachable, refused or outdated. **Open site** (`NewTabButton`) while the
site is up, settled and current.

## Exhibits — `site-row/<state>`

`live`, `deploying`, `behind`, `reconnecting`, `down`, `failed`,
`public-failing`, `public-down`, `two-sites`
(app exhibits, `home: "chrome"`, 380 px): the row expanded, drawn through
health-report's own `HealthLineView` — the line the report draws, never a
lookalike — on a fixture `SiteHealth` per state (`exhibits/internal/
fixtures.ts`). A part whose live component reads more than `site` (visitors,
messages, the deployment record) supplies its own `exhibit`, drawing the same
view from its own fixture for the `SiteExhibitState`; the rest draw their
live component on the fixture site. The exhibit is `inert`: it never deploys,
retries or opens anything.

```bash
./equin run plugins/plugin-meta/plugins/exhibits/e2e/exhibit-shot.ts --id site-row/failed --theme chrome --color-scheme dark
```

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The health report's deployed-site rows: one row per deployment from deploy.site-health (titled by its hostname; ok while live (up to date or behind main — the summary names the commits), info and transitioning while a deploy or restart runs, whatever the link says, attention while reconnecting, after a failed deploy or with a release too old for the link, critical while down, unreachable or refused), and its body — the alert (what is wrong, in one sentence) over blocks — drawn from four render slots the owning plugins contribute to — SiteLive.Glance (lines of their own under the summary, collapsed or not: visitors now, a deploy's progress), SiteLive.Step (the end of the title line: its next step — Deploy, Restart site), SiteLive.Section (body blocks) and SiteLive.Action (the footer's controls), each told the deployment and its health. Contributes its own Server block (CPU / memory / disk from the last heartbeat, uptime or last heard, dimmed when stale), Retry now and Open site.
- Web:
  - Slots:
    - `SiteLive.Glance`
    - `SiteLive.Step`
    - `SiteLive.Section`
    - `SiteLive.Action`
  - Slot contributors:
    - `SiteLive.Glance` ← `apps.deploy.analytics.dashboard`
    - `SiteLive.Glance` ← `apps.deploy.remote-deploy.site-live`
    - `SiteLive.Step` ← `apps.deploy.remote-deploy.site-live`
    - `SiteLive.Section` ← `apps.deploy.analytics.dashboard`
    - `SiteLive.Section` ← `apps.deploy.box-link.site-row`
    - `SiteLive.Action` ← `apps.deploy.box-link.site-row`
    - `SiteLive.Action` ← `apps.deploy.deploy-history`
    - `SiteLive.Action` ← `apps.deploy.deploy-history.investigate-failure`
  - Contributes:
    - `HealthReport.Row` "Deployed sites" → `SiteDetail`
    - `SiteLive.Section` "server" → `ServerSection`
    - `SiteLive.Action` "retry" → `RetryAction`
    - `SiteLive.Action` "open-site" → `OpenSiteAction`
  - Uses: 22 symbols — full list in [REFERENCE.md](./REFERENCE.md)
    - `shell/health-report` ×4
    - `network/live/live-state` ×3
    - `primitives/css/ui-kit` ×2
    - `fields/date/format.useDateFormatter`
    - `infra/endpoints.useEndpointMutation`
    - `network/live.useLive`
    - `primitives/css/fill.Fill`
    - `primitives/css/inline.Inline`
    - `primitives/css/line.Line`
    - `primitives/css/meter.Meter`
    - `primitives/css/spacing.Stack`
    - `primitives/css/text.Text`
    - `primitives/link-gesture/new-tab.NewTabButton`
    - `primitives/loading.Loading`
    - `primitives/relative-time.RelativeTime`
    - `primitives/slot-render.defineRenderSlot`
  - Exports (types):
    - `SiteExhibitState`
    - `SiteFreshness`
    - `SiteLiveExhibitProps`
    - `SiteLivePart`
    - `SiteLiveProps`
  - Exports (values):
    - `siteFreshness`
    - `SiteLive`
    - `SiteLiveAside`
    - `SiteLiveBlock`
    - `siteRunInFlight`
- Cross-plugin:
  - Uses tokens:
    - `ui/tokens/color-palette --destructive`
    - `ui/tokens/color-palette --muted-foreground`
    - `ui/tokens/color-palette --strong-foreground`
    - `ui/tokens/color-palette --success`
    - `ui/tokens/color-palette --warning`
    - `ui/tokens/density --space-2xs`
    - `ui/tokens/density --space-sm`
    - `ui/tokens/type-scale --font-weight-semibold`
  - Imported by:
    - `apps/deploy/analytics/dashboard`
    - `apps/deploy/deploy-history`
    - `apps/deploy/deploy-history/investigate-failure`
    - `apps/deploy/remote-deploy/site-live`
    - `apps/deploy/site-messages/inbox`

<!-- AUTOGENERATED:END -->

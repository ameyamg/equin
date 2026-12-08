# Agents redeploy a site on their own: deploy requests + a daily deploy window

Task: task-1796770180-7ga4ce. Status: design, not built.

## Context

Agents change the website often and want to **see their fix on equin.ai**
after it lands. Today only the user can deploy: the Deploy app's **Update**
(`POST /api/deploy/deployments/:id/run { verb: "update" }`) is an owner-only
route on main, so an agent's call is refused by main's write gate unless it
carries a Touch-ID-approved `request_main_write` token.

The user's constraints:

- **Autonomous** — no Touch ID, no approval per deploy.
- **No new MCP tool** — every tool costs context in every session. The CLI is
  free until read.
- **Not a deploy per push** — the box should not churn all day.

What already exists and is reused unchanged:

- The `update` sequence (`deployments/server/internal/run-deploy.ts`,
  `startDeployRun`): converge → build a candidate unless the bundle is current
  (`resolveBundle` + `compareToHead`) → ship, its health gate, the revert on a
  failed gate (`activate-script.ts`), deploy gates (`checkDeployGates`:
  unapproved deploy secret ⇒ `needs-approval`), fault reports
  (`script-fault-report.ts`).
- The per-server lock: the `deploy_runs_server_inflight_uq` partial unique
  index (`claimRun`, `run-state.ts`).
- What is live: `readRunningCommit(deploymentId)`
  (`remote-deploy/server`) → `{ sha, behindMain, mainSha }`.
- Ship is usually a **zero-wait swap**, not a restart
  (`research/2026-11-14-global-zero-wait-site-deploys.md`): `launch swap`
  exits 0 and visitors never wait; only a release that changes the host
  (gateway, Postgres, PgBouncer) restarts the unit. So the cost of a deploy is
  mostly box CPU / build time, not downtime — which is why coalescing (below)
  is enough and no per-agent quota is needed.

## Design

One new concept: a **deploy request** — "this deployment should be running at
least commit X". Agents file them; the daily window files them; one drainer
turns pending requests into at most one `update` at a time per deployment.

```
agent: ./equin deploy update website ──┐
                                        ├─► deploy_requests (pending) ─► drainer ─► startDeployRun(update)
deploy window (daily, per deployment) ──┘                                  ▲
                                         run closes (closeDeployRow) ──────┘
```

### 1. `deploy_requests` (new sub-plugin `apps/deploy/deploy-requests`)

Plain table on main, owned by the new plugin:

| column | |
|---|---|
| `id` | `dreq-…` |
| `deploymentId` | FK `deploy_deployments`, cascade |
| `needSha` | the commit that must be live (a commit on main) |
| `source` | `agent` \| `window` |
| `requestedBy` | conversation id (agent) or null (window) |
| `createdAt` | |
| `satisfiedByRunId` | null while pending; the run that shipped a commit containing `needSha` |
| `outcome` | null \| `live` \| `failed` \| `needs-approval` (copied from the run that took it) |

A request is **satisfied** when the running commit contains `needSha`
(`git merge-base --is-ancestor needSha runningSha`). Requests are never a
queue of deploys: any number of pending requests for one deployment are
served by ONE `update`, which ships main's HEAD (which contains all of them,
since `needSha` must be on main — refused at filing otherwise).

### 2. The drainer — `deploy-requests.drain` job

`defineJob`, keyed singleton per deployment, enqueued (never scheduled) by:

- filing a request;
- a deploy run closing (`closeDeployRow` / `failRun` / `holdRunForApproval`
  emit an event the drainer subscribes to — add `deploy.runClosed` if no
  such event exists; no polling).

Body, per deployment:

1. Read pending requests. None → done.
2. Read the running commit. Mark every pending request whose `needSha` is
   already live as `live` (satisfied by the run that shipped it). None left →
   done.
3. A run is in flight on the server → done (its close re-enqueues us).
4. Otherwise `startDeployRun({ deployment, body: { verb: "update" } })`,
   stamping the run with `requestIds` (new nullable column on `deploy_runs`,
   or a `deploy_request_runs` link — implementation's call) so History shows
   *why* it ran and *who* asked.
5. On that run's close, requests it covered get its outcome: `live` if the
   shipped commit contains `needSha`, else `failed` / `needs-approval`. A
   failed run does **not** auto-retry (a retry hides a broken deploy); the
   requests close `failed` and the existing fault report / banner carries it.

Coalescing falls out: ten agents asking during one 15-minute update produce
exactly one follow-up update, not ten.

### 3. The agent path — `./equin deploy update <composition>`

New subcommand of the existing deploy CLI
(`framework/cli/plugins/deploy/cli/index.ts`). Runs in a worktree, talks to
**main** like `./equin propose` does (`proposals/server/internal/send.ts`:
`mainOrigin()` = `namespaceUrl(MAIN_WORKTREE_NAME, "", servedGatewayPort())`,
`agentOriginHeaders(...)`, `callEndpoint`).

- `POST /api/deploy/requests` `{ composition, needSha?, conversationId? }`.
  `needSha` defaults to main's HEAD as the CLI reads it; `conversationId`
  from `CONVERSATION_ID` (as `./equin box` does). The deployment is looked
  up by composition on main (exactly one deployment per composition today;
  `--server` disambiguates when there are more).
- The route declares a **new `AgentWrite` value, `"deploy-request"`**
  (`infra/endpoints/core/agent-write.ts`), documented as: *files a request
  to ship a commit that is already on main; can pick neither the code, the
  host, nor the verb*. That is the safety argument for letting it bypass the
  write gate, and it holds by construction:
  - the body has **no verb and no bundle** — the drainer only ever runs
    `update`, which builds/ships main's HEAD;
  - `needSha` must be reachable from `refs/heads/main` (400 otherwise);
  - deploy gates still apply (an unapproved secret ⇒ `needs-approval`,
    resolved by the user as today).
- Refusals the CLI prints verbatim: unknown composition (lists known),
  `needSha` not on main ("push first: `./equin push`"), deployment's server
  never verified.
- **Already live** → exit 0 immediately: "website already runs <sha>, which
  contains <needSha>".
- Otherwise it waits, like `./equin await main-deploy`
  (`cli/plugins/await/cli/main-deploy.ts`): blocks up to `--max-wait`
  (default ~20 min) for the request's outcome, then prints the outcome and
  the URL to check (`https://<hostname>`). Exit 0 live, 1 failed /
  needs-approval (with the run's own failure sentence), 70 still running →
  `./equin await site-deploy <dreq-…>` (new await target, same pattern as
  `main-deploy`). The wait reads main's DB and wakes on the change feed's
  `pg_notify` for `deploy_requests`, with the same heartbeat safety net
  `main-deploy` uses — no polling loop as the mechanism.

Agent workflow, documented in `apps/website/CLAUDE.md` and the root
CLAUDE.md's "Driving the app" table:

```
./equin push -m "…"              # lands the fix on main
./equin await main-deploy <sha>  # (optional) main built it
./equin deploy update website    # ships it; waits; prints the live URL
```

Before pushing, verifying on the agent's own build
(`./equin build --composition website`) stays the rule — equin.ai is a
confirmation, not a test target (root CLAUDE.md, "Driving the app").

### 4. The deploy window — scheduled auto-update

Per-deployment setting, entity extension on `deploy_deployments`
(`defineExtension(_deployDeployments, "auto_update", …)`, as `box-link`
does): `{ enabled: boolean, hour: 0–23, zone: IANA }`. Default **off**; the
UI preselects 04:00 in the browser's zone when the user turns it on.

- Job `deploy-requests.window`: `defineJob`, `schedule: { cron: "0 * * * *" }`,
  `dedup: "singleton"`, main only (the jobs default), `catchUpWithinMs` 1 h.
  Each tick, for each enabled deployment whose local hour (via
  `packages/wall-clock`, so DST is right without re-deriving a cron) equals
  `hour`: if `readRunningCommit` says `behindMain > 0`, file a `window`
  request for main's HEAD. The drainer does the rest — the window shares the
  lock, the coalescing and the outcome reporting with agent requests.
- An hourly tick checking a per-record hour is the honest shape here: the
  window is per-deployment data in an IANA zone, and the automations
  `cadenceCron` takes a fixed offset (drifts across DST).
- v1 deploys on any commit behind main. A closure-aware skip ("none of the
  commits touch the website's closure", `packages/source-digest`) is a
  follow-up — at one deploy a day its cost is a ~zero-wait swap.

### 5. UI (Deploy app)

- **Auto-update** section in the deployment's Settings tab
  (`DeploymentDetail.Section`, from the new plugin's `web/index.ts`): the
  switch, the hour, the zone, and the next window in words.
- **History**: a run started for requests shows "Requested by
  <conversation chip> · window" (the existing History DataView gets a
  `requestedBy` field from the new plugin's client field over
  `deployRunHistory`).
- Pending requests show on the site's strip/overview (`SiteStrip.Cell`):
  "2 agents waiting for a deploy" while a run is in flight.

## Files

- New `plugins/apps/plugins/deploy/plugins/deploy-requests/`
  (`core/` endpoints + schemas, `server/` table, extension, drain + window
  jobs, route handler, `web/` section + history field, `CLAUDE.md`).
- `plugins/infra/plugins/endpoints/core/agent-write.ts` — `"deploy-request"`.
- `plugins/apps/plugins/deploy/plugins/deployments/server/internal/run-state.ts`
  — emit the run-closed event (if none exists); `deploy_runs` gains the
  request link.
- `plugins/framework/plugins/cli/plugins/deploy/cli/` — `update` subcommand.
- `plugins/framework/plugins/cli/plugins/await/cli/` — `site-deploy` target.
- Docs: website CLAUDE.md, root CLAUDE.md row, deployments CLAUDE.md
  ("who starts a run").

## Verification

- Unit: drainer decisions (none pending / all live / in flight / start),
  coalescing (N requests → 1 run), outcome mapping, window hour in a DST
  zone, `needSha` not on main refused.
- Worktree end-to-end: a worktree has its own deployment records and lock
  (`launched_from`), so the whole flow — file via CLI against the worktree's
  own backend (a `--target self` test flag, or the test harness), drain,
  `update` against the test server fixture (`apps/deploy/fixtures`) — runs
  without touching equin.ai.
- Live check, after landing: from an agent worktree,
  `./equin deploy update website` once the change is on main; confirm the
  History row names the conversation and the site serves the new commit
  (health report's site row: up to date).

## Open decisions (defaults proposed)

- D1: Window default off, 04:00 browser zone when turned on.
- D2: No per-agent rate limit — coalescing + zero-wait swaps make it cheap;
  revisit if the box's build load shows up.
- D3: Failed runs are not retried automatically; the agent sees the failure
  and fixes forward.

## Landed as (2026-12-09)

As designed, with these differences:

- **No `--target self` / `--self`.** A deploy ships the code of the checkout
  whose backend runs it, so the route refuses on a worktree (403) and only
  main drains (a worktree DB inherits main's open requests). A test from this
  worktree, before that guard, filed a real request on its forked copy of the
  website deployment: the deploy-secret gate stopped it before any leg ran.
- **No `./equin await site-deploy`.** `./equin deploy update` waits itself and
  resumes with `--request <dreq-…>`; it reads the row on main's database over
  the same connection it LISTENs on (a read is not an endpoint).
- **No History column.** The Settings tab's "Deploy requests" section lists
  requests (who asked, commit, outcome, run); a failed one offers Investigate.
- **The window runs once per local day** (`lastWindowDay`), so a late tick
  still catches the day; it skips a site running a commit main does not hold.
- **A dirty main checkout ends waiting requests `needs-approval`**: the update
  builds from the working tree, and a request may ship only committed code.
- **Waiting requests re-drain when main advances**, so a pass that died does
  not strand them.

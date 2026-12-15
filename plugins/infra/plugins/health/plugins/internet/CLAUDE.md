# internet

Whether the machine reaches the internet, as a timeline of outages — the
health report's `internet` cause (`HealthReport.Cause`, label "Offline",
mark `wifi-off`). Design: [`research/2026-12-15-global-health-offline-causes.md`](../../../../../../research/2026-12-15-global-health-offline-causes.md)
(plan step 3).

## Why a probe

One host unreachable is not the internet down: the deploy sites row says
"Unreachable since…" when the user's own box is away, and that stays red. So
an outage is opened only by a **probe** of a declared free service
(`connectivity-check`: `http://connectivitycheck.gstatic.com/generate_204`).
A 204 is online; any other answer is a captive portal (plain http on purpose,
so the portal can answer); no route, a reset or dropped connection
(`ECONNRESET` / `EPIPE` / `ETIMEDOUT`), or no answer within 10 s of awake
time is offline. Any other failure is a bug and is thrown. The probe sends
`Connection: close` so its sockets are never pooled (Bun ignores a
Request's `keepalive: false`, measured): a reset is never a dead socket the
last network left.

## The state machine (`server/internal/monitor.ts`, bun-tested)

- **Going offline.** A call that never reached its host asks ONE probe. Calls
  through any service client are seen by billing's `watchServiceCalls`; a
  caller outside the clients (a websocket, a git fetch) calls
  `noteUnreachable(err)` from the server barrel. A failure is answered by any
  probe started at or after it, so a burst shares one; a failure inside a
  known outage (open or past) asks nothing. A failed probe opens an outage at
  the earliest failure it answered, else its own start — never before the
  last probe that got through. A failure from before that answer asks
  nothing (the internet was up after it).
- **A network change** the OS reports always probes (the machine half: macOS
  configd's `com.apple.system.config.network_change` through `notifyutil -1`,
  one bounded child per change; Linux the first line of `ip monitor route`).
  The wifi going off opens the outage before any row fails; a failure from
  before that, confirmed offline, moves the outage's start back to it.
- **Coming back.** A network change, or a call through some client that
  reached its host (any answer), probes while an outage is open. No local
  signal tells an outage upstream (the ISP) ended, so each probe that finds
  the internet down enqueues `internet.reprobe` 30 s later (hold `seconds`:
  the probe's 10 s bound) — the one scheduled part, never running while
  online. A probe that gets through
  closes the outage at its answer.
- The probe's own call is never a signal (it would ask the next probe).

State: `internet.outages` (live value, notified), the last `OUTAGES_MAX` (20)
outages oldest first, kept in this backend's memory — a restart starts empty
and a row failing again re-probes. Every backend keeps its own.

## For rows: `unreachableStatus` (core)

A row never writes `causedBy` itself. It keeps the failure's facts — from
its LATEST attempt, not its first ("since" is the row's words): a host down
before an outage and still down after must not stay folded — and maps them
through the helper:

```ts
import { unreachableStatus } from "@plugins/infra/plugins/health/plugins/internet/core";
// (failure, { summary, title?, state? }) => critical (default) | attention — typed by `state`
import {
  unreachableFailure, // (err: UnreachableError) => UnreachableFailure
  UnreachableFailureSchema, // zod: { kind: "unreachable", host, code, at }
  unreachableCodeOfText, // a child process's stderr → its could-not-reach code, or null
} from "@plugins/packages/plugins/unreachable/core";

// where a call through a service client fails (ServiceUnreachable is an UnreachableError;
// the client already told the monitor)
catch (err) { if (err instanceof UnreachableError) stored = unreachableFailure(err); else throw err; }
// a call outside every client (a websocket, a git fetch, a child process's stderr): the
// server's noteUnreachable asks the probe AND answers the facts, so a kept failure is
// never one no probe saw
catch (err) { if (err instanceof UnreachableError) stored = noteUnreachable(err); else throw err; }
// in useStatus
return unreachableStatus(stored, { summary: `Unreachable since ${clockTime(stored.at)}` });
// = { state: "critical", summary, causedBy: { cause: "internet", at: stored.at } }
```

The report folds it grey under "Offline since …" while `at` lies inside an
outage; outside every outage (the internet was up, the host itself away) it
counts red, as before.

Rows that read it today: the deployed-site rows (box-link's ssh tunnel:
`dial` on `unreachable` / `reconnecting`, read from ssh's stderr by
infra/ssh's `tunnelUnreachableCode`) and GitHub events (a reconnecting
forwarder's `dial`, from its last words), Billing (a live meter's read
that threw an `UnreachableError` is stored `unreachable` with its `dial`;
the row folds when every meter needing a look is one) and Backup (a target
that threw one records `unreachable`; the row folds when every gap of the
latest run is one — no failed source, no target that was answered). A row whose failure is already
`unknown` while offline (the Email row's steps, the server OS rows, the
updates row, which records nothing for an unreachable upstream) needs none.

## Not covered

- Exec children (a supervised job's body) never tell the monitor: the
  billing listener is attached in `onReady`, which exec skips, and each
  process has its own monitor. An outage seen only there is not opened.
- A failed read of `internet.outages` in a tab throws, so the report draws
  the cause crashed (explaining nothing) until the report remounts:
  `HealthOutages` has no transient error state.
- While online, each new unreachable failure probes once (a burst shares
  it): a row retrying a host that is really away probes at its retry rate.

- Platforms other than macOS and Linux have no network-change watch: an
  outage there ends by the re-probe or a call that gets through.
- On Linux the `ip` a change wait leaves behind dies of SIGPIPE at the next
  route change (at most one lingers).
- Not measured with the wifi really off on the machine (it would cut the
  agent session's own link): the state machine is tested with scripted
  probes.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The health report's internet cause: Offline, its wifi-off mark on the dot while an outage lasts or explains a failure, its outages read live from internet.outages — so a row whose failure never reached its host (unreachableStatus) is folded grey under 'Offline since …' instead of counted red. Whether the machine reaches the internet, as the internet.outages live value (this backend's recent outages, kept in memory): a call that never reached its host — through any service client (billing's watchServiceCalls), or noteUnreachable(err) from a caller outside them — asks one confirming probe of Google's connectivity check (connectivity-check, http generate_204: anything but the 204 is a captive portal); a failed probe opens an outage at the earliest failure it answered. A network change (noteNetworkChange, from the machine half) always probes; a call that reached its host, and the internet.reprobe job enqueued 30 s after each failed probe, probe only while an outage is open; a probe that gets through closes it.
- Web:
  - Contributes: `HealthReport.Cause` "internet"
  - Uses:
    - `network/live.useLive`
    - `shell/health-report.HealthReport`
- Server:
  - Contributes:
    - `external-services` "connectivity-check"
    - `resource.declare` "internet.outages"
  - Uses:
    - `infra/jobs.defineJob`
    - `integrations/billing.defineExternalService`
    - `integrations/billing.ExternalService`
    - `integrations/billing.ServiceCallOutcome`
    - `integrations/billing.ServiceUnreachable`
    - `integrations/billing.watchServiceCalls`
    - `network/live.serveValue`
  - Exports (values):
    - `noteNetworkChange`
    - `noteUnreachable`
  - Register: `defineJob('internet.reprobe')`
  - Resources: `internet.outages` (push, notified, capped: OUTAGES_MAX)
- Core:
  - Uses:
    - `network/live.liveValue`
    - `packages/list-bound.cappedList`
  - Exports (types):
    - `InternetOutage`
    - `InternetOutages`
  - Exports (values):
    - `INTERNET_CAUSE`
    - `internetOutages`
    - `InternetOutageSchema`
    - `InternetOutagesSchema`
    - `OUTAGES_MAX`
    - `unreachableStatus`
- Cross-plugin:
  - Imported by:
    - `apps/deploy/box-link/link`
    - `apps/deploy/box-link/site-row`
    - `apps/deploy/deployments`
    - `apps/mail/cache`
    - `backup`
    - `debug/billing`
    - `integrations/github-billing`
    - `integrations/github-events`

<!-- AUTOGENERATED:END -->

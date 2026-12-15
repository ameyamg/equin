# Health report: offline is a cause, not four red rows

## Context

When the machine loses the internet, every health row that talks to an outside
host (GitHub events, deploy sites, upstream, mail hops, billing meters, …) goes
red on its own, and the dot says "🔴 4". The user wants:

1. an offline icon on the dot, like the CPU/RAM marks;
2. rows that fail *because* the machine is offline not to count as red;
3. no hand-written per-row flag (`dependsOn: ["internet"]`) that an author can
   forget or get wrong.

Assumption: "model offline" means the machine's internet connection (the user
never answered the "machine or Claude API?" question).

## Mental model (the end state)

> **A red row says why.** Either the failure is its own, or it carries the
> failure's cause, read off the error itself, never written by hand.
> **A cause is a plugin-owned handle with a timeline of outages.** The report
> folds a row whose failure happened during an outage of its cause: grey,
> uncounted, listed under the cause. The dot shows the cause's icon while the
> outage lasts.

Four layers, each knowing only the one below:

```
health-report             HealthCause contribution + causedBy + the fold    (knows nobody)
   ▲
infra/health/internet     the `internet` cause: machine state, its outage timeline, the wifi_off mark
   ▲
packages/unreachable      UnreachableError + classifyNetworkError(err)      (plain leaf)
   ▲
billing client, rows      fetch failures classified at the one choke point; rows map a
                          stored `unreachable` reason through internet's helper
```

### Before / after: the error

```ts
// BEFORE: billing/server/internal/service.ts `send`
const response = await inServiceScope(entry.id, () => d.fetch(request));
// offline → fetch's own TypeError / Bun code, indistinguishable from a bug

// AFTER
const response = await inServiceScope(entry.id, () => d.fetch(request))
  .catch((err) => { throw classifyNetworkError(err, { service: entry.id, host }); });
// classifyNetworkError: Bun/Node "couldn't reach the host" codes → ServiceUnreachable
// (extends UnreachableError, carries service, host, code, at); anything else rethrown as is
```

One spot covers every `defineExternalService` client (28 today). Non-HTTP paths
(github-events' websocket, the sites link, upstream's git fetch) call the same
`classifyNetworkError` where they catch today.

### Before / after: what a row stores and returns

```ts
// BEFORE: a row only has a string or an enum to go on
if (linkState.kind === "unreachable")
  return { state: "critical", summary: `Unreachable since ${clockTime(since)}` };
// offline → red, counted

// AFTER: the stored failure is typed; the row maps it through the cause's helper
if (linkState.kind === "unreachable")
  return unreachableStatus(linkState.failure, `Unreachable since ${clockTime(since)}`);
// = { state: "critical", summary, causedBy: { cause: "internet", at: failure.at } }
```

### Before / after: the status type (forgetting is a type error)

```ts
// BEFORE: health-report/core/types.ts
| { state: "critical"; summary: string; title?: string; transitioning?: boolean }

// AFTER: red and amber must say why
| { state: "critical"; summary: string; title?: string; transitioning?: boolean; causedBy: CausedBy }
export type CausedBy = OwnFailure | { cause: HealthCauseId; at: number };
export const ownFailure: OwnFailure = { cause: null };  // "this is the row's own breakage"
```

A row cannot write a red status without choosing. `ownFailure` is the honest
default for a local breakage; a row whose failure came from the network returns
the cause's helper instead. The value comes from the failure, not the author's
judgement.

### Before / after: the fold

```ts
// BEFORE: health-report/core/merge.ts fold
if (level === "attention" || level === "critical") count++;

// AFTER: a failure inside its cause's outage is explained, like an acknowledged attention
const outage = explainingOutage(status, causes);   // the cause's outage containing status.causedBy.at
if (outage) { explained.push({ status, cause }); continue; }   // not counted, no colour
```

`HealthReport.Cause({ id: "internet", label: "Offline", icon: symbol("wifi_off"),
useOutages })` is a new contribution kind beside `Row`. `useOutages()` returns
the cause's recent outages `{ from, to? }` (`to` unset = ongoing). The report
draws one "Offline since 14:02" line with the explained rows under it in grey;
the dot shows the cause's mark (the existing `marks` list) while an outage is
ongoing or explains a row.

### Result

| Situation | Before | After |
|---|---|---|
| Wifi off, 4 internet rows failing | 🔴 4 | 🟢 + wifi_off; report: "Offline since 14:02" with the 4 rows grey under it |
| Wifi off, Resend answers 401 earlier | 🔴 | 🔴 1 (a refusal is the row's own failure) |
| Online, my deploy site's box is down | 🔴 | 🔴 (unreachable, but no outage of the internet contains it) |
| Back online, a row hasn't retried yet | 🔴 flash until retry | grey: its failure is inside the past outage, until the next attempt overwrites it |

The outage timeline, not a "currently offline" flag, is what removes the
reconnect flash and keeps "my site is down" red.

## The internet cause: why it needs a probe

Rejected: deriving "offline" from failures alone. One host unreachable is not
the internet being down (the deploy-sites row says "Unreachable since…" when the
user's own box is down, and that must stay red). So:

- **Going offline**: `noteUnreachable(err)` (called by `classifyNetworkError`'s
  callers, via the internet plugin's server barrel) triggers ONE probe (a declared
  free external service: `GET https://www.gstatic.com/generate_204`, which also
  catches captive portals). The probe fails → an outage opens at the failure's `at`.
- **Coming back**: push signals, no polling: the OS route monitor (a long-lived
  `route -n monitor` on macOS, `ip monitor route` on Linux, no native code) and
  any successful external-service call (`noteReached()` from `send`) trigger a
  probe. A probe that succeeds closes the outage.
- **ISP outage with no route change**: no local signal exists, so while an outage
  is open, a documented scheduled `defineJob` re-probes every 30 s. It never runs
  while online.
- State: `internet.outages` liveValue, the last N outages, kept in machine memory
  (an outage before a restart is not needed: rows re-fail and re-probe).

## Plan

Each step is one push, in order.

1. **`packages/unreachable`** (new leaf): `UnreachableError { host, code, at }`,
   `classifyNetworkError(err, ctx)`. First measure Bun's real codes for DNS
   failure, refused, no route and wifi off (the repo only has guesses:
   `ConnectionRefused`, `FailedToOpenSocket`, `ENOTFOUND`; see
   `infra/mcp/browser/server/internal/host-client.ts:371`'s local `isUnreachable`,
   which moves here). Tests: one per code, plus "other errors rethrown untouched".
2. **billing client**: `send` in `integrations/billing/server/internal/service.ts`
   throws `ServiceUnreachable` (exported beside `CallNotSentError`). Callers that
   wrap fetch errors (`GmailUnreachableError` in `gmail/api/server/internal/transport.ts`)
   keep the classified error as `cause`.
3. **`infra/plugins/health/plugins/internet`** (new, beside `connection-row`):
   machine probe + route monitor + outage state, `noteUnreachable` / `noteReached`,
   the `internet.outages` liveValue, `unreachableStatus(failure, summary)` in core,
   and the `HealthReport.Cause` contribution in web.
4. **health-report**: the `HealthReport.Cause` slot, `CausedBy` on attention and
   critical (optional in this step), the fold in `core/merge.ts` next to the
   ambient branch, the cause line and grey explained rows in the panel, the
   mark on the dot (`health-report-button.tsx`, existing `marks`).
5. **Rows**: store a typed `unreachable` failure and return `unreachableStatus`,
   starting with the rows that already have an unreachable kind: deploy sites
   (`box-link/site-row/web/internal/status.ts`), upstream (`upstream/core/internal/status.ts`
   `kind: "unreachable"`), github-events forwarders, billing meter reads (add
   `"unreachable"` to `READ_FAILURES`, `billing/core/internal/meters.ts:438`),
   then mail hops, backup, box-os.
6. **Make `causedBy` required** on attention and critical: every other row
   writes `ownFailure`. This is the type guard that makes a new internet row
   impossible to write without choosing.

Not covered: `claude-code` and `mail-sorting` fail through Claude Code's own API
errors, not our fetch. They stay red offline until Claude Code's error is
classified (follow-up task). Central (auth/central) calls providers with raw
fetch and cannot import the catalogue: out of scope.

## Verification

- `./equin test` on `packages/unreachable`, `health-report/core/merge` (fold:
  inside / outside / ongoing outage, own failure never folded) and the internet
  plugin's outage state machine (probe results drive open/close).
- On the build, with wifi off: the dot turns green with the wifi_off mark, the
  report shows "Offline since …" with the failing rows grey under it; wifi back
  on: the mark goes, rows not retried yet stay grey, then go green on retry.
- With wifi on, stop a deploy box: the sites row stays red.
- `register_before_after` for the dot and the report, offline.

# request-origin

Who caused a request, and the durable writes it causes.

## The signal

An automated browser session stamps the agent headers on every request it issues.
`withBrowser` sets them on the browser CONTEXT, so they cover the SPA's own
`fetch` calls too — one edit marks every e2e script, every future one, and every
ad-hoc `screenshot.ts --click` drive, with nothing to opt into.

(`<prefix>` is `LEGACY_IDS.headerPrefix`: a tab open across a deploy keeps sending the old spelling.)

```
<prefix>origin: agent
<prefix>origin-source: e2e:runs-surface
```

Read them with `originOf(req)`; send them with `agentOriginHeaders(source)`. A
write with no request behind it (a job, boot propagation, a CLI verb) spells
itself `systemOrigin("…")`.

A browser's mark (`agentBrowserMark` — `markAgentContext`, the Playwright
patch) adds `<prefix>origin-client: browser`, and a marked page's live socket
carries `AGENT_SOCKET_PARAM`: so `requestClientKey` tells an automated browser
session (`agent-browser:<source>`) from a direct agent client of the same
source (`agent:<source>` — the harness's `agentFetch`, the agent browser's
revert, a CLI, a proposal send). Attribution only (op-rate leaves browser
sessions' calls unjudged); `originOf` ignores it. A route that keeps the mark
on its own target strips `AGENT_MARK_HEADER_NAMES`.

**The page mark.** A page cannot read its own request headers (the shell is a
static file), so an automated session also marks every document it loads with
a global set by an init script; `pageOrigin()` reads it in the browser
(`user` | `agent { source }`). `markAgentContext(context, source)` stamps both
halves on a Playwright context at once — the e2e harness and the agent browser
host both use it, so a session cannot carry one without the other. It is for
person-only recorders (app usage: `apps-core/app-usage` records nothing on a
marked page), never an authority — the server still decides from `originOf`.

## An agent session's own browsers

The harness is not the only way an agent drives a browser: a scratch script can
`import { webkit } from "playwright"` and launch one itself. On 2026-12-08 one
did, against main, pressed Enter in the Home prompt, and filed two tasks as the
user (each auto-launched an agent) — its requests carried no mark, so main could
not tell them from the user's own browser.

So the mark rides the process tree. The agent launcher
(`conversations/agent-launch`) delivers `EQUIN_AGENT_BROWSER_MARK` —
`agentBrowserMark(agentSessionBrowserSource(conversationId))` as JSON — into
every agent session's environment, and the repo patches `playwright-core`
(`patches/playwright-core@<version>.patch`, `equinMarkAgentBrowsers`) to apply
it to EVERY browser context its client creates while that variable is set:
`newContext`, `newPage`, `launchPersistentContext`, a `connectOverCDP` default
context, any engine. Per context: the headers (a script's own extra headers
kept beside them, and `setExtraHTTPHeaders` later keeps them too), the page
mark, and a route that strips the headers off any host that is not the local
gateway's (`localhost`, `*.localhost`, `127.0.0.1`, `[::1]` — a custom header
makes a third-party fetch preflight). A context whose caller sets the mark's
headers itself (the harness, the agent browser: `markAgentContext`) owns them:
its source wins, and the patch's strip steps aside, so a harness run against a
remote `--url` keeps its mark there. The strip is best-effort: a script's own
route that continues a third-party request, a redirect off the gateway, or a
WebSocket handshake carries the headers out. Any route turns Chromium's HTTP
cache off, so a raw agent script measures cold-cache loads, as the harness
always has.

`request-origin:playwright-mark-patched` fails when the locked
`playwright-core` has no patch carrying `equinMarkAgentBrowsers` (bun keys a
patch by exact version, so an upgrade must re-make it).

Still unmarked (each needs a deliberate step, not an accident): another
automation library (puppeteer, Selenium, Python Playwright — none installed), a
browser binary started by hand and driven over CDP without Playwright, a
process that unsets the variable, a Playwright `request.newContext()` outside a
browser (a Node-side fetch — see Known limits), `open <url>` (the user's own
browser, a GET), and Claude-in-Chrome (the user's own Chrome). An agent
session started before this mark shipped has no variable until it is
relaunched.

## Why this plugin exists

The headers were written out independently in three places — the harness, the
pages agent-origin create-hook, and prose. A third consumer (config_v2's
agent-write ledger) made that a "these must agree" invariant with nothing
enforcing it. This is the one spelling, and `originOf` is the one reading, so a
consumer cannot classify provenance slightly differently from its neighbour.

## Main is read-only for agent sessions

On main's backend, a write (POST / PUT / PATCH / DELETE) whose request reads as
`agent` here is refused with a `403` before its handler runs — unless its
endpoint declares `agentWrite` (`"telemetry"`: logs, latency samples, slow ops,
boot traces, reports; `"agent-control"`: the agent-write revert). The gate lives
in the endpoints primitive (`endpointHandler` in `infra/endpoints/core`, decided
once per route from `isMain()`), and server-core's `HttpRoutes` type admits only
endpoint-built handlers on a write route, so no raw handler can skip it.
Worktree deploys are unchanged. Design:
[`research/2026-10-22-global-main-read-only-for-agent-sessions.md`](../../../../research/2026-10-22-global-main-read-only-for-agent-sessions.md).

`UNREVERTED_WRITE_HEADER` (`<prefix>unreverted-write`) is the third
header: `fetchEndpoint` stamps it on every write to an endpoint that does not
declare `agentReverted` — "this request records nothing an agent-write revert
undoes". The agent browser's write drain does not wait for such a request
before reverting. `originOf` carries it as the agent arm's `claimsUnreverted`,
and the agent-write ledger refuses (throws) to record a write that made the
claim, so a missing `agentReverted` is a loud failure, never a write the revert
silently missed. Main's write gate reads the endpoint definition, never a
header.

## Consumers

- **`apps/pages/agent-origin`** stamps a marker on every page an agent created,
  segregates them into the Pages sidebar's Scratch section, and sweeps them
  after 24h.
  [`research/2026-07-29-global-agent-origin-provenance-for-pages.md`](../../../../research/2026-07-29-global-agent-origin-provenance-for-pages.md)
- **[`agent-write-ledger`](plugins/agent-write-ledger/CLAUDE.md)** (sub-plugin)
  snapshots the pre-write bytes of whatever an agent-origin request overwrites,
  one ledger per domain, so the e2e harness can restore them at both ends of a
  run. Its ledgers:
  - **`config_v2`** — every config document (`Config documents`).
    [`research/2026-08-30-global-agent-config-write-revert-ledger.md`](../../../../research/2026-08-30-global-agent-config-write-revert-ledger.md)
  - **`apps/prototypes/files`** — each prototype's shared option picks
    (`Prototype option picks`).
    [`research/2026-09-16-global-shared-prototype-option-picks.md`](../../../../research/2026-09-16-global-shared-prototype-option-picks.md)

## Known limits

- **Raw `curl` is unmarked.** Nothing can mark it; the harness is the dominant
  path and this is stated rather than papered over.
- **The main write gate trusts the headers it reads.** Page JS that strips or
  overrides the agent headers is a user to it. A raw `curl` is now told apart
  by `writeCallerOf` (`framework/principal`; no `Sec-Fetch-Site` = a tool) — reported in watch mode,
  refused once the gate enforces
  (`research/2026-11-27-global-main-write-gate-privileged-access.md`) — but a
  tool that deliberately sends `Sec-Fetch-Site` passes for a browser. Accepted:
  the gate keeps agents from writing to main by accident, it is not a security
  boundary.
- **A script's own Node-side `fetch` is not covered by the browser context.**
  That is a real hole with a silent failure mode, so it has its own remedy and
  its own rule: `agentFetch` in the e2e harness, enforced by
  `agent-origin-safety/no-unmarked-app-fetch`.

## Not the principal

Provenance (`user` / `agent`) is a different question from **who may call at
all** — the principal (`owner` / `anonymous`) the gateway stamps on every
request and the socket hosts gate every route on
([`framework/principal`](../../../framework/plugins/principal/CLAUDE.md)).
An agent session's browser is same-origin, so it is the owner; this plugin then
says which owner-side actor wrote. The two stay separate for now — the agent
gate is an accident guard on main, the principal is a security boundary — and
fold together in Hosted, where an agent becomes a principal of its own
(`research/2026-10-28-global-http-edge-principal.md`).

## Leaf by contract

String literals and one `Request` header read — no `node:*`, no db. That is what
lets the `e2e` runtime (whose boundary grants `core` barrels only) import the
same module the server does. Never add an import that breaks it. (This is about
this plugin's own `core`; the ledger sub-plugin is a separate plugin with its
own server half.)

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Who caused a request: the two provenance headers an automated browser session stamps on every request it issues, the WriteOrigin type a durable write records, and the single reading of those headers. A leaf — string literals and one Request read, no node:*, no db — so the e2e harness that SETS the headers and the server plugins that ACT on them share one spelling.
- Core:
  - Uses: `framework/product-name.LEGACY_IDS`
  - Exports (types):
    - `AgentBrowserMark`
    - `AgentMarkableContext`
    - `PageOrigin`
    - `RequestClient`
    - `WriteOrigin`
  - Exports (values):
    - `AGENT_MARK_HEADER_NAMES`
    - `AGENT_ORIGIN`
    - `AGENT_SOCKET_PARAM`
    - `agentBrowserMark`
    - `agentMarkedSocketUrl`
    - `agentOriginHeaders`
    - `agentSessionBrowserSource`
    - `markAgentContext`
    - `ORIGIN_CLIENT_HEADER`
    - `ORIGIN_HEADER`
    - `ORIGIN_SOURCE_HEADER`
    - `originOf`
    - `pageOrigin`
    - `parseRequestClientKey`
    - `requestClientKey`
    - `systemOrigin`
    - `UNREVERTED_WRITE_HEADER`
- Cross-plugin:
  - Imported by: 28 plugins — full list in [REFERENCE.md](./REFERENCE.md)
    - `apps` ×7
    - `infra` ×4
    - `config_v2` ×3
    - `tasks` ×3
    - `auth` ×2
    - `conversations` ×2
    - `debug` ×2
    - `framework` ×2
    - `apps-core/app-usage`
    - `primitives/networking`
    - `ui/theme-engine/saved-themes`
- Sub-plugins:
  - **`agent-write-ledger`** [exempt] — Shared agent-write ledger: defineAgentWriteLedger lets a domain snapshot the files an agent-origin request is about to overwrite (first write wins) and put them back on revert, skipping anything a…

<!-- AUTOGENERATED:END -->
